import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import {
  expectToast,
  idFromUrl,
  newPassword,
  newRunId,
  openDialog,
  registerBusiness,
  testEmail,
} from '../support/ui.js';
import { API_V1 } from '../support/urls.js';

/**
 * CLAUDE.md §24, scenario 32: two businesses registered side by side. The
 * second one cannot see, open, search for, or change the first one's records,
 * on the screens or by calling the API with its own session.
 */
test.describe.configure({ mode: 'serial' });

const API = API_V1;
const run = newRunId();
const password = newPassword();
const SECRET_CUSTOMER = `Alice Secret${run}`;
const SECRET_CATEGORY = `Vault ${run}`;

let contextA: BrowserContext;
let contextB: BrowserContext;
let a: Page;
let b: Page;
let customerPathOfA = '';
let categoryPathOfA = '';
let tenantIdOfA = '';

const main = (page: Page) => page.getByRole('main');

interface Session {
  csrfToken: string;
  tenant: { id: string };
}

async function session(page: Page): Promise<Session> {
  const me = await page.request.get(`${API}/auth/me`);
  expect(me.status()).toBe(200);
  return ((await me.json()) as { data: Session }).data;
}

test.beforeAll(async ({ browser }) => {
  contextA = await browser.newContext();
  contextB = await browser.newContext();
  a = await contextA.newPage();
  b = await contextB.newPage();
});

test.afterAll(async () => {
  await contextA?.close();
  await contextB?.close();
});

test('32a the first business records a customer and a category', async () => {
  await registerBusiness(a, {
    businessName: `E2E Alpha ${run}`,
    firstName: 'Ana',
    lastName: 'Alpha',
    email: testEmail('alpha', run),
    password,
  });
  tenantIdOfA = (await session(a)).tenant.id;

  await a.goto('/app/customers');
  await a.getByRole('button', { name: 'Add customer' }).first().click();
  const dialog = await openDialog(a, 'Add customer');
  await dialog.getByLabel('First name').fill('Alice');
  await dialog.getByLabel('Last name (optional)').fill(`Secret${run}`);
  await dialog.getByLabel('Phone (optional)').fill('09170000001');
  await dialog.getByRole('button', { name: 'Add customer' }).click();
  await expectToast(a, 'Customer added');
  await a.getByRole('link', { name: SECRET_CUSTOMER, exact: true }).click();
  await a.waitForURL(/\/app\/customers\/[0-9a-f-]{36}$/);
  await expect(main(a)).toContainText(SECRET_CUSTOMER);
  customerPathOfA = new URL(a.url()).pathname;

  await a.goto('/app/categories');
  await a.getByRole('button', { name: 'New category' }).click();
  const category = await openDialog(a, 'New category');
  await category.getByLabel('Name', { exact: true }).fill(SECRET_CATEGORY);
  await category.getByRole('button', { name: 'Create category' }).click();
  await expectToast(a, 'Category created', SECRET_CATEGORY);
  await a.getByRole('link', { name: SECRET_CATEGORY, exact: true }).click();
  await a.waitForURL(/\/app\/categories\/[0-9a-f-]{36}$/);
  categoryPathOfA = new URL(a.url()).pathname;
});

test('32b a second business starts with only its own category and cannot find the first one’s records', async () => {
  await registerBusiness(b, {
    businessName: `E2E Beta ${run}`,
    firstName: 'Ben',
    lastName: 'Beta',
    email: testEmail('beta', run),
    password,
    businessType: 'Cars and vehicles',
  });
  expect((await session(b)).tenant.id).not.toBe(tenantIdOfA);

  await b.goto('/app/customers');
  await expect(main(b)).toContainText('No customers yet');
  await b.goto('/app/categories');
  // Only the category of the type it chose at sign-up: nothing of the first business.
  await expect(main(b)).toContainText('Cars and vehicles');
  await expect(main(b)).not.toContainText(SECRET_CATEGORY);
  await expect(main(b)).not.toContainText('Dress and fashion');
  await b.goto('/app/bookings');
  await expect(main(b)).not.toContainText('BK-');

  // The search in the top bar looks across bookings, customers, and assets.
  const search = b.getByRole('combobox', { name: 'Search bookings, customers, and assets' });
  await search.fill(`Secret${run}`);
  await expect(b.getByRole('banner')).toContainText('Nothing matches');
  await expect(b.getByRole('banner')).not.toContainText(SECRET_CUSTOMER);

  // The same search finds the customer for the business it belongs to.
  await a.goto('/app');
  await a
    .getByRole('combobox', { name: 'Search bookings, customers, and assets' })
    .fill(`Secret${run}`);
  await expect(a.getByRole('banner')).toContainText(SECRET_CUSTOMER);
});

test('32c the second business cannot open the first one’s pages by address', async () => {
  await b.goto(customerPathOfA);
  await expect(main(b)).toContainText('That customer was not found.');
  await expect(main(b)).not.toContainText(SECRET_CUSTOMER);

  await b.goto(categoryPathOfA);
  await expect(main(b)).toContainText('That category was not found.');
  await expect(main(b)).not.toContainText(SECRET_CATEGORY);
});

test('32d the API refuses the second business, whatever tenant id it sends', async () => {
  const customerId = customerPathOfA.split('/').pop()!;
  const categoryId = categoryPathOfA.split('/').pop()!;
  const { csrfToken } = await session(b);
  // A tenant id supplied by the client is never authorization.
  const spoofed = { 'X-CSRF-Token': csrfToken, 'X-Tenant-Id': tenantIdOfA };

  // The owner of the record can read it, so a 404 below is isolation and not a wrong address.
  expect((await a.request.get(`${API}/customers/${customerId}`)).status()).toBe(200);
  expect((await a.request.get(`${API}/categories/${categoryId}`)).status()).toBe(200);

  const read = await b.request.get(`${API}/customers/${customerId}`, { headers: spoofed });
  expect(read.status()).toBe(404);

  const list = await b.request.get(`${API}/customers?tenantId=${tenantIdOfA}`, {
    headers: spoofed,
  });
  expect(list.status()).toBe(200);
  expect(JSON.stringify(await list.json())).not.toContain(`Secret${run}`);

  const change = await b.request.put(`${API}/customers/${customerId}`, {
    headers: spoofed,
    data: { firstName: 'Taken', lastName: 'Over' },
  });
  expect(change.status()).toBe(404);

  const category = await b.request.get(`${API}/categories/${categoryId}`, { headers: spoofed });
  expect(category.status()).toBe(404);

  const remove = await b.request.delete(`${API}/categories/${categoryId}`, { headers: spoofed });
  expect(remove.status()).toBe(404);

  // Nothing changed for the first business.
  await a.goto(customerPathOfA);
  await expect(main(a)).toContainText(SECRET_CUSTOMER);
  await a.goto('/app/categories');
  await expect(a.getByRole('link', { name: SECRET_CATEGORY })).toBeVisible();
  expect(idFromUrl(a)).toBe('categories');
});
