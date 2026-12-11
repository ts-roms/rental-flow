import { randomBytes } from 'node:crypto';
import { expect, type Locator, type Page } from '@playwright/test';

/** A short id that keeps the records of one run apart from every other run's. */
export const newRunId = (): string => `${Date.now().toString(36)}${randomBytes(2).toString('hex')}`;

/**
 * A password for accounts the tests register themselves. Generated per run,
 * held only in memory, and never printed.
 */
export const newPassword = (): string => `E2e-${randomBytes(12).toString('base64url')}-9z`;

/** Test accounts use a reserved domain; the mail lands in Mailpit. */
export const testEmail = (label: string, runId: string): string => `${label}-${runId}@example.test`;

export interface NewBusiness {
  businessName: string;
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  /** Names of the business types to tick on the sign-up form. */
  businessTypes?: string[];
}

/** Registers a business through the sign-up page and waits for its dashboard. */
export async function registerBusiness(page: Page, business: NewBusiness): Promise<void> {
  await page.goto('/register');
  await page.getByLabel('Business name').fill(business.businessName);
  await page.getByLabel('First name').fill(business.firstName);
  await page.getByLabel('Last name').fill(business.lastName);
  await page.getByLabel('Email').fill(business.email);
  await page.getByLabel('Password').fill(business.password);
  for (const type of business.businessTypes ?? []) {
    await page.getByRole('checkbox', { name: type, exact: true }).check();
  }
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();
}

/** The business's address on the public site, read from its Settings page. */
export async function readTenantSlug(page: Page): Promise<string> {
  await page.goto('/app/settings');
  const address = page
    .locator('main code')
    .filter({ hasText: /^\/[a-z0-9-]+$/ })
    .first();
  await expect(address).toBeVisible();
  return (await address.innerText()).trim().replace(/^\//, '');
}

/**
 * Waits for a toast with this title (and description, when given), then
 * dismisses it so a later toast with the same title is not mistaken for it.
 */
export async function expectToast(page: Page, title: string, description?: string): Promise<void> {
  const dismiss = page.getByRole('button', { name: `Dismiss notification: ${title}` }).first();
  await expect(dismiss).toBeVisible();
  if (description) {
    await expect(page.getByRole('status').filter({ hasText: title }).first()).toContainText(
      description,
    );
  }
  await dismiss.click();
  await expect(dismiss).toBeHidden();
}

/** The dialog that is open, checked by its title. */
export async function openDialog(page: Page, title: string | RegExp): Promise<Locator> {
  const dialog = page.getByRole('dialog', { name: title });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Chooses the option of a select whose text matches, whatever else the option says. */
export async function selectOptionMatching(select: Locator, text: RegExp): Promise<void> {
  const option = select.locator('option').filter({ hasText: text }).first();
  const value = await option.getAttribute('value');
  if (value === null) throw new Error(`No option matching ${String(text)}`);
  await select.selectOption(value);
}

/** The first booking reference (BK-…) shown inside `scope`. */
export async function readBookingReference(scope: Locator): Promise<string> {
  const reference = scope.getByText(/BK-[A-Z0-9]{4,}/).first();
  await expect(reference).toBeVisible();
  const match = /BK-[A-Z0-9]+/.exec(await reference.innerText());
  if (!match) throw new Error('No booking reference on the page.');
  return match[0];
}

/** The last path segment of the page's address, for example a record id. */
export const idFromUrl = (page: Page): string => {
  const id = new URL(page.url()).pathname.split('/').filter(Boolean).pop();
  if (!id) throw new Error(`No id in ${page.url()}`);
  return id;
};
