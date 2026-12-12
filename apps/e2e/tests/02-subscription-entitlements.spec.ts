import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { usePlan } from '../support/platform.js';
import { API_V1 } from '../support/urls.js';
import {
  expectToast,
  newPassword,
  newRunId,
  openDialog,
  readTenantSlug,
  registerBusiness,
  testEmail,
} from '../support/ui.js';

/**
 * CLAUDE.md §24, scenario 31: what a plan allows is enforced by the API, and
 * the screens say so. A business on Starter is held to one branch, three
 * users, and no custom roles, assistant, or analytics; on Professional the
 * same actions go through.
 */
test.describe.configure({ mode: 'serial' });

const run = newRunId();
const password = newPassword();
const business = `E2E Limits ${run}`;

let context: BrowserContext;
let owner: Page;
let slug = '';

const main = (page: Page) => page.getByRole('main');

/** Sends a request the way the app's SDK does: session cookies plus the CSRF token. */
async function apiPost(page: Page, path: string, body: object) {
  const me = await page.request.get(`${API_V1}/auth/me`);
  const { data } = (await me.json()) as { data: { csrfToken: string } };
  return page.request.post(`${API_V1}${path}`, {
    data: body,
    headers: { 'X-CSRF-Token': data.csrfToken },
  });
}

async function tryToAddBranch(code: string, name: string) {
  await owner.goto('/app/branches');
  await owner.getByRole('button', { name: 'New branch' }).click();
  const dialog = await openDialog(owner, 'New branch');
  await dialog.getByLabel('Code', { exact: true }).fill(code);
  await dialog.getByLabel('Name', { exact: true }).fill(name);
  await dialog.getByRole('button', { name: 'Create branch' }).click();
  return dialog;
}

async function invite(email: string) {
  await owner.goto('/app/team');
  await owner.getByLabel('Email', { exact: true }).fill(email);
  await owner.getByLabel('Role', { exact: true }).selectOption({ label: 'Staff' });
  await owner.getByRole('button', { name: 'Send invitation' }).click();
}

test.beforeAll(async ({ browser }) => {
  context = await browser.newContext();
  owner = await context.newPage();
});

test.afterAll(async () => {
  await context?.close();
});

test('31a a business on the Starter plan sees its plan and limits', async () => {
  await registerBusiness(owner, {
    businessName: business,
    firstName: 'Petra',
    lastName: 'Planner',
    email: testEmail('limits', run),
    password,
  });
  slug = await readTenantSlug(owner);

  // Setup without a screen: the plan is set the way a platform administrator
  // would set it from /admin, which needs a password tests may not read.
  await usePlan(slug, 'STARTER');

  await owner.goto('/app/billing');
  await expect(main(owner).getByRole('definition').filter({ hasText: 'Starter' })).toBeVisible();
  await expect(main(owner)).toContainText(/Users\s*1 \/ 3/);
  await expect(main(owner)).toContainText(/Branches\s*1 \/ 1/);
});

test('31b Starter refuses a second branch', async () => {
  const dialog = await tryToAddBranch('SOUTH', 'South branch');
  await expect(dialog.getByRole('alert')).toContainText(/Your Starter plan allows 1 active branch/);

  await owner.goto('/app/branches');
  await expect(owner.getByRole('row', { name: /^MAIN Main branch/ })).toBeVisible();
  await expect(owner.getByRole('row').filter({ hasText: 'South branch' })).toHaveCount(0);
});

test('31c Starter refuses a fourth user, counting pending invitations', async () => {
  await invite(testEmail('limits-a', run));
  await expectToast(owner, 'Invitation sent');
  await invite(testEmail('limits-b', run));
  await expectToast(owner, 'Invitation sent');

  await invite(testEmail('limits-c', run));
  await expect(main(owner).getByRole('alert')).toContainText(/Starter plan allows 3/);
  await owner.reload();
  await expect(owner.getByRole('row').filter({ hasText: testEmail('limits-c', run) })).toHaveCount(
    0,
  );

  await owner.goto('/app/billing');
  await expect(main(owner)).toContainText(/Users\s*3 \/ 3/);
});

test('31c2 Starter allows one main category; an extra one is bought in Billing', async () => {
  // The business type chosen at sign-up is the one main category Starter includes.
  await owner.goto('/app/categories');
  await expect(main(owner)).toContainText('1 of 1 main category used');
  const create = async (name: string) => {
    await owner.getByRole('button', { name: 'New category' }).click();
    const dialog = await openDialog(owner, 'New category');
    await dialog.getByLabel('Name', { exact: true }).fill(name);
    await dialog.getByRole('button', { name: 'Create category' }).click();
    return dialog;
  };
  const refused = await create(`Costumes ${run}`);
  await expect(refused.getByRole('alert')).toContainText(/Starter plan allows 1 main category/);
  await refused.getByRole('button', { name: 'Cancel' }).click();

  // The notice leads to the add-on in Billing.
  await main(owner).getByRole('link', { name: 'add an extra category' }).click();
  await expect(owner).toHaveURL(/\/app\/billing#extra-categories$/);
  await expect(main(owner)).toContainText('Your plan includes 1 main category');
  await expect(main(owner)).toContainText('₱299.00 a month');
  const count = main(owner).getByLabel('Extra categories', { exact: true });
  await expect(count).toHaveValue('0');
  await count.fill('1');
  await main(owner).getByRole('button', { name: 'Update' }).click();
  const confirm = await openDialog(owner, 'Add 1 extra category?');
  // In the trial nothing is charged yet.
  await expect(confirm).toContainText('on your first invoice when the trial ends');
  await confirm.getByRole('button', { name: 'Add', exact: true }).click();
  await expectToast(owner, 'Extra categories updated', '1 extra category');
  await expect(main(owner)).toContainText('1 of 2 in use (1 with the plan, 1 extra)');
  await expect(main(owner)).toContainText(/Main categories\s*1 \/ 2/);

  // Now the second main category is accepted.
  await owner.goto('/app/categories');
  await expect(main(owner)).toContainText('1 of 2 main categories used');
  await create(`Costumes ${run}`);
  await expectToast(owner, 'Category created', `Costumes ${run}`);
});

test('31d Starter has no custom roles, assistant, or analytics, on screen and in the API', async () => {
  await owner.goto('/app/roles');
  await expect(main(owner)).toContainText('Custom roles are not included in your plan.');
  await expect(owner.getByRole('button', { name: 'New role' })).toHaveCount(0);

  await owner.goto('/app/assistant');
  await expect(main(owner)).toContainText('The assistant is not included in your plan');
  await expect(owner.getByLabel('Your question')).toHaveCount(0);

  await owner.goto('/app/reports');
  await owner.getByRole('tab', { name: 'Analytics' }).click();
  await expect(owner.getByRole('tabpanel', { name: 'Analytics' })).toContainText(
    'Analytics are included in the Professional plan',
  );

  // Hiding a screen is not the control: the API refuses the same things.
  const refusalOf = async (response: Awaited<ReturnType<typeof apiPost>>) => {
    const body = (await response.json()) as { error?: { code?: string } };
    return { status: response.status(), code: body.error?.code };
  };
  const notInPlan = { status: 403, code: 'FEATURE_NOT_IN_PLAN' };
  expect(
    await refusalOf(await apiPost(owner, '/ai/chat', { message: 'Give me a summary of today' })),
  ).toEqual(notInPlan);
  expect(
    await refusalOf(
      await apiPost(owner, '/roles', { name: 'Sneaky', description: '', permissions: [] }),
    ),
  ).toEqual(notInPlan);
  expect(await refusalOf(await owner.request.get(`${API_V1}/reports/analytics`))).toEqual(
    notInPlan,
  );
});

test('31e on the Professional plan the same actions are allowed', async () => {
  // Setup without a screen, as above.
  await usePlan(slug, 'PROFESSIONAL');

  await owner.goto('/app/billing');
  await expect(
    main(owner).getByRole('definition').filter({ hasText: 'Professional' }),
  ).toBeVisible();
  await expect(main(owner)).toContainText(/Branches\s*1 \/ 5/);

  const dialog = await tryToAddBranch('SOUTH', 'South branch');
  await expectToast(owner, 'Branch created', 'South branch');
  await expect(dialog).toBeHidden();
  await expect(owner.getByRole('row', { name: /^SOUTH South branch/ })).toBeVisible();

  await invite(testEmail('limits-c', run));
  await expectToast(owner, 'Invitation sent');

  await owner.goto('/app/roles');
  await expect(owner.getByRole('button', { name: 'New role' })).toBeVisible();

  await owner.goto('/app/assistant');
  await owner.getByLabel('Your question').fill('Give me a summary of today');
  await owner.getByRole('button', { name: 'Ask', exact: true }).click();
  const log = owner.getByRole('log', { name: 'Questions and answers' });
  await expect(log).toContainText('You asked: Give me a summary of today');
  await expect(log).toContainText('built-in rules');

  await owner.goto('/app/reports');
  await owner.getByRole('tab', { name: 'Analytics' }).click();
  await expect(owner.getByRole('tabpanel', { name: 'Analytics' })).toContainText('Average booking');
});
