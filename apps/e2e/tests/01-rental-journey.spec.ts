import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { daysAhead } from '../support/dates.js';
import { emailedLink } from '../support/mail.js';
import { makeRentalLate, usePlan } from '../support/platform.js';
import {
  expectToast,
  idFromUrl,
  newPassword,
  newRunId,
  openDialog,
  readBookingReference,
  readTenantSlug,
  registerBusiness,
  selectOptionMatching,
  testEmail,
} from '../support/ui.js';

/**
 * One rental business from sign-up to a settled, completed rental, in the
 * order CLAUDE.md §24 lists the essential scenarios. The tests share three
 * signed-in browsers (owner, employee, customer) and run in order; when one
 * fails, the ones after it are skipped because they depend on it.
 *
 * Every step is done through the screens. The three exceptions are marked
 * "Setup without a screen" where they happen.
 */
test.describe.configure({ mode: 'serial' });

const run = newRunId();
const password = newPassword();
const business = `E2E Rentals ${run}`;
const ownerEmail = testEmail('owner', run);
const staffEmail = testEmail('staff', run);
const customerEmail = testEmail('customer', run);

const CATEGORY = 'Cameras';
const PRODUCT = 'Mirrorless Camera Kit';
const start = daysAhead(3);
const end = daysAhead(4);
const extendedTo = daysAhead(5);

let ownerContext: BrowserContext;
let staffContext: BrowserContext;
let customerContext: BrowserContext;
let owner: Page;
let staff: Page;
let customer: Page;

/** Filled in as the journey goes. */
let slug = '';
let productPath = '';
let storeProductPath = '';
let onlineReference = '';
let onlineBookingPath = '';
let staffReference = '';
let rentalPath = '';

const main = (page: Page) => page.getByRole('main');
const financeRow = (page: Page, name: RegExp) =>
  page.getByRole('table').filter({ hasText: 'What is owed' }).getByRole('row', { name });

async function takePayment(page: Page, amount: string, expectedPrefill?: string) {
  await page.getByRole('button', { name: 'Take payment' }).click();
  const dialog = await openDialog(page, /^Take payment for BK-/);
  const field = dialog.getByLabel('Amount (PHP)');
  if (expectedPrefill) await expect(field).toHaveValue(expectedPrefill);
  await field.fill(amount);
  await dialog.getByLabel('How it was paid').selectOption({ label: 'Cash' });
  await dialog.getByRole('button', { name: 'Record payment' }).click();
  await expectToast(page, 'Payment recorded');
  await expect(dialog).toBeHidden();
}

async function useDeposit(page: Page, charge: RegExp, expectedAmount: string) {
  await page.getByRole('button', { name: 'Use deposit' }).click();
  const dialog = await openDialog(page, /^Use the deposit of BK-/);
  await selectOptionMatching(dialog.getByLabel('What the deposit pays for'), charge);
  await expect(dialog.getByLabel('Amount (PHP)')).toHaveValue(expectedAmount);
  await dialog.getByLabel('Reason').fill('Agreed with the customer at the return');
  await dialog.getByRole('button', { name: 'Use deposit' }).click();
  await expectToast(page, 'Deposit used');
  await expect(dialog).toBeHidden();
}

/** The filter is a row of radio buttons drawn as tabs; a person clicks the label. */
async function showCustomerBookings(which: 'All' | 'Upcoming' | 'Out now' | 'Past') {
  const filter = customer.getByRole('group', { name: 'Which bookings to show' });
  await filter.getByText(which, { exact: true }).click();
  await expect(filter.getByRole('radio', { name: which })).toBeChecked();
}

test.beforeAll(async ({ browser }) => {
  ownerContext = await browser.newContext();
  staffContext = await browser.newContext();
  customerContext = await browser.newContext();
  owner = await ownerContext.newPage();
  staff = await staffContext.newPage();
  customer = await customerContext.newPage();
});

test.afterAll(async () => {
  await ownerContext?.close();
  await staffContext?.close();
  await customerContext?.close();
});

test('01 registers a tenant', async () => {
  await registerBusiness(owner, {
    businessName: business,
    firstName: 'Olivia',
    lastName: 'Owner',
    email: ownerEmail,
    password,
    // What this business rents out: sets up that category and no other.
    businessType: 'Dress and fashion',
  });
  await expect(main(owner)).toContainText(`Welcome back, Olivia!`);
  await expect(main(owner)).toContainText(business);
  await expect(owner.getByRole('button', { name: /Olivia Owner, account menu/ })).toContainText(
    'Owner',
  );

  slug = await readTenantSlug(owner);
  expect(slug).toContain(run);

  // Setup without a screen: the plan a new business starts on is a platform
  // setting. The journey needs several branches, custom roles, the assistant,
  // analytics, and the public site, so the business is put on Enterprise the way a platform
  // administrator would from /admin (which needs a password tests may not read).
  await usePlan(slug, 'ENTERPRISE');
  await owner.goto('/app/billing');
  await expect(main(owner).getByRole('definition').filter({ hasText: 'Enterprise' })).toBeVisible();
});

test('02 completes onboarding: verifies the email address and fills in the business profile', async () => {
  await owner.goto('/app');
  await expect(owner.getByText('Verify your email address')).toBeVisible();

  await owner.goto(await emailedLink(ownerEmail, '/verify-email'));
  await expect(owner.getByRole('heading', { name: 'Email verified' })).toBeVisible();
  await owner.getByRole('link', { name: 'Continue to RentFlow' }).click();
  await expect(owner.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();
  await expect(owner.getByText('Verify your email address')).toBeHidden();

  await owner.goto('/app/settings');
  await owner.getByLabel('Contact email').fill(`hello-${run}@example.test`);
  await owner.getByLabel('Contact phone').fill('09171234567');
  await owner.getByLabel('City', { exact: true }).fill('Quezon City');
  await owner
    .getByLabel('Cancellation policy')
    .fill('Free cancellation up to 48 hours before the start.');
  await expect(owner.getByLabel('Payment before hand-over')).toHaveValue(/.+/);
  await owner.getByLabel('Payment before hand-over').selectOption({
    label: 'Rental charges and deposit',
  });
  await owner.getByRole('button', { name: 'Save changes' }).click();
  await expectToast(owner, 'Settings saved');

  await owner.reload();
  await expect(owner.getByLabel('Contact phone')).toHaveValue('09171234567');
  await expect(owner.getByLabel('Currency')).toHaveValue('PHP');
});

test('03 creates a branch', async () => {
  await owner.goto('/app/branches');
  await owner.getByRole('button', { name: 'New branch' }).click();
  const dialog = await openDialog(owner, 'New branch');
  await dialog.getByLabel('Code', { exact: true }).fill('NORTH');
  await dialog.getByLabel('Name', { exact: true }).fill('North branch');
  await dialog.getByLabel('City', { exact: true }).fill('Caloocan');
  await dialog.getByRole('button', { name: 'Create branch' }).click();
  await expectToast(owner, 'Branch created', 'North branch');

  await expect(
    owner.getByRole('row', { name: /^NORTH North branch Caloocan Active/ }),
  ).toBeVisible();
  await expect(owner.getByRole('row', { name: /^MAIN Main branch Default/ })).toBeVisible();
});

test('04 creates an employee: invitation by email, accepted in another browser', async () => {
  await owner.goto('/app/team');
  await owner.getByLabel('Email', { exact: true }).fill(staffEmail);
  await owner.getByLabel('Role', { exact: true }).selectOption({ label: 'Rental manager' });
  await owner.getByRole('button', { name: 'Send invitation' }).click();
  await expectToast(owner, 'Invitation sent', staffEmail);

  await staff.goto(await emailedLink(staffEmail, '/accept-invite'));
  await staff.getByLabel('First name').fill('Sam');
  await staff.getByLabel('Last name').fill('Staff');
  await staff.getByLabel('Choose a password').fill(password);
  await staff.getByRole('button', { name: 'Create account and join' }).click();
  await expect(staff.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();
  await expect(staff.getByRole('button', { name: /Sam Staff, account menu/ })).toBeVisible();
  // A rental manager does not manage the team or the subscription.
  await expect(staff.getByRole('navigation', { name: 'Main' })).toContainText('Bookings');
  await expect(
    staff.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Billing' }),
  ).toHaveCount(0);

  // The employee signs out and back in with the password they chose.
  await staff.getByRole('button', { name: /Sam Staff, account menu/ }).click();
  await staff.getByRole('menuitem', { name: 'Logout' }).click();
  await staff.waitForURL(/\/login/);
  await staff.getByLabel('Email').fill(staffEmail);
  await staff.getByLabel('Password').fill(password);
  await staff.getByRole('button', { name: 'Sign in' }).click();
  await expect(staff.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();

  await owner.reload();
  const member = owner.getByRole('row').filter({ hasText: staffEmail }).first();
  await expect(member).toContainText('Sam Staff');
  await expect(member).toContainText('Rental manager');
  await expect(member).toContainText('Active');
});

test('05 configures roles: a custom role, given to the employee', async () => {
  await owner.goto('/app/roles');
  await owner.getByRole('button', { name: 'New role' }).click();
  const dialog = await openDialog(owner, 'New role');
  await dialog.getByLabel('Name', { exact: true }).fill('Front desk');
  await dialog.getByLabel('Description').fill('Answers customers and takes payments.');
  await dialog.getByRole('checkbox', { name: 'View customers', exact: true }).check();
  await dialog.getByRole('checkbox', { name: 'Take payments and issue receipts' }).check();
  await dialog
    .getByRole('checkbox', { name: 'View payments, deposits, refunds, and what each booking owes' })
    .check();
  await dialog.getByRole('button', { name: 'Create role' }).click();
  await expectToast(owner, 'Role created', 'Front desk');
  const role = owner.getByRole('row', { name: /^Front desk Custom/ });
  await expect(role).toBeVisible();
  await expect(role).toContainText('Answers customers and takes payments.');

  await owner.goto('/app/team');
  const member = owner.getByRole('row').filter({ hasText: staffEmail }).first();
  await member.getByRole('button', { name: 'Change roles' }).click();
  const roles = await openDialog(owner, 'Change roles');
  await expect(roles.getByRole('checkbox', { name: 'Rental manager' })).toBeChecked();
  await roles.getByRole('checkbox', { name: 'Front desk' }).check();
  await roles.getByRole('button', { name: 'Save roles' }).click();
  await expectToast(owner, 'Roles updated', 'Sam Staff');
  await expect(member).toContainText('Front desk');
  await expect(member).toContainText('Rental manager');
});

test('06 creates a category', async () => {
  await owner.goto('/app/categories');
  // Only the business type chosen at sign-up was set up.
  await expect(main(owner)).toContainText('Dress and fashion');
  await expect(main(owner)).not.toContainText('Cars and vehicles');
  await expect(main(owner)).not.toContainText('Sports courts');
  await owner.getByRole('button', { name: 'New category' }).click();
  const dialog = await openDialog(owner, 'New category');
  await dialog.getByLabel('Name', { exact: true }).fill(CATEGORY);
  await dialog.getByLabel('Description').fill('Cameras, lenses, and lighting.');
  await dialog
    .getByLabel('How items are tracked')
    .selectOption({ label: 'Individually tracked items' });
  await dialog.getByRole('checkbox', { name: 'Inspection required' }).check();
  await dialog.getByRole('button', { name: 'Create category' }).click();
  await expectToast(owner, 'Category created', CATEGORY);
  await expect(
    owner.getByRole('row', { name: /^Cameras Individually tracked items 0 0 Active/ }),
  ).toBeVisible();
});

test('07 creates a rental product', async () => {
  await owner.goto('/app/products/new');
  await owner.getByLabel('Name', { exact: true }).fill(PRODUCT);
  await owner.getByLabel('Category', { exact: true }).selectOption({ label: CATEGORY });
  await owner.getByLabel('How it is tracked').selectOption({ label: 'Individually tracked items' });
  await owner.getByLabel('Replacement value (PHP)').fill('45000');
  await owner.getByLabel('Description').fill('Body, 24-70mm lens, two batteries, and a charger.');
  await owner.getByRole('button', { name: 'Create product' }).click();
  await expectToast(owner, 'Product created', PRODUCT);

  await expect(owner.getByRole('heading', { name: PRODUCT, level: 1 })).toBeVisible();
  await expect(main(owner)).toContainText('Draft');
  await expect(main(owner)).toContainText('0 of 0 available');
  productPath = new URL(owner.url()).pathname;
});

test('08 registers assets', async () => {
  for (const tag of ['CAM-001', 'CAM-002']) {
    await owner.goto('/app/assets/new');
    await owner.getByLabel('Product', { exact: true }).selectOption({ label: PRODUCT });
    await owner.getByLabel('Branch', { exact: true }).selectOption({ label: 'Main branch' });
    await owner.getByLabel('Asset tag').fill(tag);
    await owner.getByLabel('Serial number').fill(`SN-${run}-${tag}`);
    await owner.getByLabel('Condition', { exact: true }).selectOption({ label: 'Good' });
    await owner.getByRole('button', { name: 'Register asset' }).click();
    await expectToast(owner, 'Asset registered', tag);
    await expect(owner.getByRole('heading', { name: tag, level: 1 })).toBeVisible();
  }

  // A product that does not exist yet is added from the picker, without leaving the form.
  await owner.goto('/app/assets/new');
  await owner.getByLabel('Asset tag').fill('TRI-001');
  await owner.getByLabel('Product', { exact: true }).selectOption({ label: '+ Add product…' });
  const adding = await openDialog(owner, 'Add product');
  await expect(adding.getByLabel('How it is tracked')).toBeDisabled();
  await expect(adding.getByLabel('How it is tracked')).toHaveValue('SERIALIZED');
  // An empty form says what is missing and saves nothing, here or behind the dialog.
  await adding.getByRole('button', { name: 'Create product' }).click();
  await expect(adding).toContainText('Choose a category');
  await adding.getByLabel('Name', { exact: true }).fill(`Tripod ${run}`);
  await adding.getByLabel('Category', { exact: true }).selectOption({ label: CATEGORY });
  await adding.getByRole('button', { name: 'Create product' }).click();
  await expectToast(owner, 'Product created', `Tripod ${run}`);
  await expect(adding).toBeHidden();
  // Still on the asset form, with the new product chosen and what was typed kept.
  await expect(owner).toHaveURL(/\/app\/assets\/new$/);
  await expect(owner.getByLabel('Product', { exact: true }).locator('option:checked')).toHaveText(
    `Tripod ${run}`,
  );
  await expect(owner.getByLabel('Asset tag')).toHaveValue('TRI-001');

  await owner.goto('/app/assets');
  for (const tag of ['CAM-001', 'CAM-002']) {
    await expect(
      owner.getByRole('row', {
        name: new RegExp(`^${tag} S/N SN-${run}-${tag} ${PRODUCT} — Main branch Good Available`),
      }),
    ).toBeVisible();
  }
});

test('09 configures rates, the deposit and the late fee, and publishes the product', async () => {
  await owner.goto(productPath);
  await owner.getByRole('button', { name: 'Add rate' }).click();
  const rates = owner.getByRole('group', { name: 'Rates' });
  await rates.getByLabel('Charged').selectOption({ label: 'Per day (24 hours)' });
  await rates.getByLabel('Price (PHP)').fill('1500');
  await owner.getByRole('button', { name: 'Save rates' }).click();
  await expectToast(owner, 'Rates saved', PRODUCT);

  await owner.goto('/app/rental-rules');
  const rules = owner.getByRole('group', { name: 'Rental rules', exact: true });
  await rules
    .getByLabel('Deposit', { exact: true })
    .selectOption({ label: 'Fixed amount per unit' });
  await rules.getByLabel('Deposit per unit (PHP)').fill('2000');
  await rules.getByLabel('Late fee charged per').selectOption({ label: 'Started hour late' });
  await rules.getByLabel('Late fee amount (PHP)').fill('100');
  await owner.getByRole('button', { name: 'Save rules' }).click();
  await expectToast(owner, 'Rental rules saved');

  await owner.goto(productPath);
  await expect(main(owner)).toContainText('₱2,000.00 per unit');
  await expect(main(owner)).toContainText('₱100.00 per hour late');
  await owner.getByRole('button', { name: 'Publish' }).click();
  await expectToast(owner, 'Product published', PRODUCT);
  await expect(main(owner)).toContainText('2 of 2 available');

  // The pricing engine prices one day: charges, deposit, and the total.
  await owner.goto('/app/pricing');
  const quote = owner.getByRole('tabpanel', { name: 'Quote' });
  await quote.getByLabel('Product', { exact: true }).selectOption({ label: PRODUCT });
  await quote.getByLabel('Branch', { exact: true }).selectOption({ label: 'Main branch' });
  await quote.getByLabel('Starts', { exact: true }).fill(start.at('09:00'));
  await quote.getByLabel('Ends', { exact: true }).fill(end.at('09:00'));
  await quote.getByRole('button', { name: 'Get quote' }).click();
  await expect(quote).toContainText('₱1,500.00');
  await expect(quote).toContainText('₱2,000.00');
  await expect(quote).toContainText('₱3,500.00');
});

test('02b finishes onboarding: opens the public booking site', async () => {
  await customer.goto(`/${slug}`);
  await expect(customer.getByText('There is no site at this address')).toBeVisible();

  await owner.goto('/app/storefront');
  const status = owner.getByRole('tabpanel', { name: 'Status' });
  await expect(status).toContainText('Done: At least one active product');
  await expect(status).toContainText('Done: A rate for every active product');
  await expect(status).toContainText('Done: A contact phone number or email address');
  await expect(status).toContainText('Done: A cancellation policy for customers to accept');
  await owner.getByRole('switch', { name: 'Public site' }).click();
  await expectToast(owner, 'The public site is on');
  await expect(owner.getByRole('switch', { name: 'Public site' })).toBeChecked();

  await customer.goto(`/${slug}`);
  await expect(customer.getByRole('heading', { name: business, level: 1 })).toBeVisible();
  await expect(customer.getByRole('region', { name: 'Policies' })).toContainText(
    'Free cancellation up to 48 hours before the start.',
  );
});

test('10 searches availability on the public site', async () => {
  await customer.goto(`/${slug}/products`);
  await customer.getByRole('link', { name: new RegExp(PRODUCT) }).click();
  await expect(customer.getByRole('heading', { name: PRODUCT, level: 1 })).toBeVisible();
  storeProductPath = new URL(customer.url()).pathname;

  await customer.getByLabel('Starts', { exact: true }).fill(start.at('09:00'));
  await customer.getByLabel('Ends', { exact: true }).fill(end.at('09:00'));
  await expect(customer.getByText('Available for this time.')).toBeVisible();
  await expect(main(customer)).toContainText('Total to pay');
  await expect(main(customer)).toContainText('₱3,500.00');
  await expect(customer.getByRole('link', { name: 'Book now' })).toBeVisible();
});

test('11 creates a customer account on the public site', async () => {
  await customer.goto(`/${slug}/register`);
  await customer.getByLabel('First name').fill('Carla');
  await customer.getByLabel('Last name').fill('Customer');
  await customer.getByLabel('Email').fill(customerEmail);
  await customer.getByLabel('Phone number').fill('09181234567');
  await customer.getByLabel('Password').fill(password);
  await customer.getByRole('checkbox', { name: /I agree that my details are shared/ }).check();
  await customer.getByRole('button', { name: 'Create account' }).click();
  await expect(customer.getByRole('heading', { name: 'Check your email' })).toBeVisible();

  await customer.goto(await emailedLink(customerEmail, '/verify-email'));
  await expect(customer.getByRole('heading', { name: 'Email verified' })).toBeVisible();
  await customer.getByRole('link', { name: 'Continue to your account' }).click();
  await expect(customer.getByRole('heading', { name: 'Welcome, Carla' })).toBeVisible();
  await expect(main(customer)).toContainText(customerEmail);

  // The business sees the new customer.
  await owner.goto('/app/customers');
  await expect(owner.getByRole('row').filter({ hasText: customerEmail })).toContainText(
    'Carla Customer',
  );
});

test('12 submits an online booking', async () => {
  await customer.goto(storeProductPath);
  await customer.getByLabel('Starts', { exact: true }).fill(start.at('09:00'));
  await customer.getByLabel('Ends', { exact: true }).fill(end.at('09:00'));
  await expect(customer.getByText('Available for this time.')).toBeVisible();
  await customer.getByRole('link', { name: 'Book now' }).click();

  await expect(customer.getByRole('heading', { name: 'Checkout', level: 1 })).toBeVisible();
  await expect(main(customer)).toContainText(PRODUCT);
  await expect(main(customer)).toContainText(start.shown);
  await customer
    .getByLabel('Note for the business (optional)')
    .fill('Pick-up at 9 in the morning.');
  await customer.getByRole('checkbox', { name: /I have read and accept/ }).check();
  await customer.getByRole('button', { name: 'Send booking' }).click();

  await customer.waitForURL(/\/account\/bookings\/[0-9a-f-]{36}/);
  onlineReference = await readBookingReference(main(customer));
  await expect(main(customer)).toContainText('Pending');
  await expect(main(customer)).toContainText('₱3,500.00');

  // The booking reaches the business as pending, holding one unit.
  await owner.goto('/app/bookings');
  const row = owner.getByRole('row').filter({ hasText: onlineReference });
  await expect(row).toContainText('Carla Customer');
  await expect(row).toContainText('Pending');
  await expect(row).toContainText('Online');
  await row.getByRole('link', { name: onlineReference }).click();
  await expect(owner.getByRole('heading', { name: onlineReference, level: 1 })).toBeVisible();
  onlineBookingPath = new URL(owner.url()).pathname;
  await expect(main(owner)).toContainText(/Holding: CAM-00[12]/);
});

test('13 creates a staff-assisted booking', async () => {
  await staff.goto('/app/bookings/new');
  // Nobody is listed until a search; adding a customer is the last choice in the list.
  await expect(staff.getByRole('listbox', { name: 'Matching customers' })).toBeHidden();
  await staff.getByLabel('Find a customer').fill('Walter Walkin');
  await expect(staff.getByText('No active customer matches “Walter Walkin”.')).toBeVisible();
  await staff.getByRole('option', { name: 'Add customer “Walter Walkin”' }).click();
  const dialog = await openDialog(staff, 'Add customer');
  // What was searched for is already filled in.
  await expect(dialog.getByLabel('First name')).toHaveValue('Walter');
  await dialog.getByLabel('First name').fill('Walter');
  await dialog.getByLabel('Last name (optional)').fill('Walkin');
  await dialog.getByLabel('Phone (optional)').fill('09191234567');
  await dialog.getByRole('button', { name: 'Add customer' }).click();
  await expectToast(staff, 'Customer added', 'Walter Walkin');
  await expect(staff.getByRole('button', { name: 'Change customer' })).toBeVisible();

  await staff.getByLabel('Branch', { exact: true }).selectOption({ label: 'Main branch' });
  await staff.getByLabel('Starts', { exact: true }).fill(start.at('09:00'));
  await staff.getByLabel('Ends', { exact: true }).fill(end.at('09:00'));
  const item = staff.getByRole('group', { name: 'Item 1' });
  await staff.getByLabel('Add a product').fill(PRODUCT);
  await staff.getByRole('option', { name: PRODUCT }).click();
  // One of the two units is already held by the online booking.
  await expect(item.getByRole('status')).toHaveText('1 of 2 free');
  await staff.getByLabel('Where the booking came from').selectOption({ label: 'Walk-in' });
  await staff.getByRole('radio', { name: 'Confirm now' }).check();
  const summary = main(staff).getByRole('complementary');
  await expect(summary).toContainText('₱3,500.00');
  await summary.getByRole('button', { name: 'Book and confirm' }).click();
  await expectToast(staff, 'Booking made');

  await staff.waitForURL(/\/app\/bookings\/[0-9a-f-]{36}$/);
  staffReference = await readBookingReference(staff.getByRole('heading', { level: 1 }));
  expect(staffReference).not.toBe(onlineReference);
  await expect(main(staff)).toContainText('Walk-in booking');
  await expect(main(staff)).toContainText('Confirmed');
  await expect(main(staff)).toContainText(/Holding: CAM-00[12]/);

  // The calendar shows it in its day, its week and its month.
  await owner.goto(`/app/calendar?view=day&date=${start.iso}`);
  const booking = (view: string) =>
    owner
      .getByRole('tabpanel', { name: view })
      .getByRole('link', { name: new RegExp(`Walter Walkin.*${staffReference}`) })
      .first();
  await expect(booking('Day')).toBeVisible();
  await owner.getByRole('tab', { name: 'Week' }).click();
  await expect(booking('Week')).toBeVisible();
  await owner.getByRole('tab', { name: 'Month' }).click();
  await expect(booking('Month')).toBeVisible();
  // Hiding confirmed bookings takes it away.
  // The choice is kept in the address, so the box changes once the page has followed it.
  const confirmed = owner.getByRole('checkbox', { name: 'Confirmed' });
  await confirmed.click();
  await expect(confirmed).not.toBeChecked();
  await expect(booking('Month')).toBeHidden();
  await confirmed.click();
  await expect(confirmed).toBeChecked();
  await expect(booking('Month')).toBeVisible();
});

test('14 refuses an overlapping reservation when every unit is taken', async () => {
  await staff.goto('/app/bookings/new');
  await staff.getByLabel('Find a customer').fill('Walkin');
  await staff.getByRole('option', { name: /^Walter Walkin/ }).click();
  await expect(staff.getByRole('button', { name: 'Change customer' })).toBeVisible();
  // Inside the period both units are already booked for.
  await staff.getByLabel('Starts', { exact: true }).fill(start.at('12:00'));
  await staff.getByLabel('Ends', { exact: true }).fill(start.at('18:00'));
  const item = staff.getByRole('group', { name: 'Item 1' });
  await staff.getByLabel('Add a product').fill(PRODUCT);
  await staff.getByRole('option', { name: PRODUCT }).click();
  await expect(item.getByRole('status')).toHaveText('Not available: 0 of 2 free.');

  // The screen does not stop the attempt; the API and the database refuse it.
  const summary = main(staff).getByRole('complementary');
  await summary.getByRole('button', { name: 'Hold the booking' }).click();
  const refusal = summary.getByRole('alert');
  await expect(refusal).toContainText('Not available for this period');
  await expect(refusal).toContainText(`${PRODUCT} is not available for this period.`);
  expect(new URL(staff.url()).pathname).toBe('/app/bookings/new');

  await staff.goto('/app/bookings');
  await expect(staff.getByRole('navigation', { name: 'Pagination' })).toContainText('2 records');

  // The public site says the same to a customer.
  await customer.goto(storeProductPath);
  await customer.getByLabel('Starts', { exact: true }).fill(start.at('09:00'));
  await customer.getByLabel('Ends', { exact: true }).fill(end.at('09:00'));
  await expect(customer.getByText('Not available for this time.')).toBeVisible();
  await expect(customer.getByRole('link', { name: 'Book now' })).toHaveCount(0);
});

test('15 confirms the online booking', async () => {
  await owner.goto(onlineBookingPath);
  await expect(main(owner)).toContainText('Pending');
  await owner.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expectToast(owner, 'Booking confirmed', onlineReference);
  await expect(owner.getByRole('link', { name: 'Hand over' })).toBeVisible();
  await expect(main(owner)).toContainText(/changed from\s*Pending\s*to\s*Confirmed/);

  await customer.goto(`/${slug}/account/bookings`);
  const card = customer.getByRole('link').filter({ hasText: onlineReference });
  await expect(card).toContainText('Confirmed');
});

test('16 processes a payment for the rental charges', async () => {
  // Before anything is paid the hand-over is blocked by the business's own rule.
  await owner.goto(`${onlineBookingPath}/check-out`);
  const blocked = owner
    .getByRole('alert')
    .filter({ hasText: 'Payment is needed before the hand-over' });
  await expect(blocked).toContainText('PHP 1500.00 of the rental charges has not been paid.');
  await expect(blocked).toContainText(
    'PHP 2000.00 of the security deposit has not been collected.',
  );
  await expect(owner.getByRole('button', { name: 'Hand over' })).toBeDisabled();

  await owner.goto(onlineBookingPath);
  await takePayment(owner, '1500', '3500.00');
  await expect(financeRow(owner, /^Rental charges ₱1,500\.00 ₱1,500\.00 ₱0\.00/)).toBeVisible();
  await expect(financeRow(owner, /^Total ₱1,500\.00 ₱1,500\.00 ₱2,000\.00/)).toBeVisible();
  await expect(
    owner.getByRole('row', { name: /Cash Received ₱1,500\.00 Rental charges Olivia Owner/ }),
  ).toBeVisible();
});

test('17 collects the security deposit', async () => {
  await owner.goto(onlineBookingPath);
  await takePayment(owner, '2000', '2000.00');
  await expect(
    financeRow(owner, /^Security deposit .*Collected ₱2,000\.00 · used ₱0\.00 · refunded ₱0\.00/),
  ).toContainText(/₱2,000\.00\s*held now/);
  await expect(
    owner.getByRole('row', { name: /Cash Received ₱2,000\.00 Security deposit Olivia Owner/ }),
  ).toBeVisible();
  await expect(main(owner)).toContainText(/Collected\s*\+₱2,000\.00/);

  await owner.goto(`${onlineBookingPath}/check-out`);
  await expect(owner.getByRole('heading', { name: 'Hand over', level: 1 })).toBeVisible();
  await expect(owner.getByText('Payment is needed before the hand-over')).toHaveCount(0);
});

test('18 generates the rental agreement, opens the PDF, and records the acknowledgment', async () => {
  await owner.goto(`${onlineBookingPath}/check-out`);
  await owner.getByRole('button', { name: 'Generate agreement' }).click();
  await expectToast(owner, 'Agreement generated', `${onlineReference}-A1`);
  await expect(main(owner)).toContainText(`${onlineReference}-A1`);
  await expect(main(owner)).toContainText('Waiting for acknowledgment');

  // The file opens in a new tab through a short-lived signed link.
  const [link, popup] = await Promise.all([
    owner.waitForResponse((response) =>
      /\/api\/v1\/documents\/[^/]+\/download$/.test(new URL(response.url()).pathname),
    ),
    owner.waitForEvent('popup'),
    owner.getByRole('button', { name: 'Download' }).click(),
  ]);
  expect(link.status()).toBe(200);
  const { data } = (await link.json()) as { data: { url: string } };
  const file = await owner.request.get(data.url);
  expect(file.status()).toBe(200);
  expect((await file.body()).subarray(0, 5).toString('latin1')).toBe('%PDF-');
  await popup.close();

  await owner.getByRole('button', { name: 'Record acknowledgment' }).click();
  const dialog = await openDialog(owner, 'Record acknowledgment');
  await expect(dialog.getByLabel('Name of the person who accepted')).toHaveValue('Carla Customer');
  await dialog.getByLabel('How they accepted').selectOption({ label: 'In person, at the counter' });
  await dialog.getByRole('button', { name: 'Record acknowledgment' }).click();
  await expectToast(owner, 'Acknowledgment recorded', `${onlineReference}-A1`);
  await expect(main(owner)).toContainText('Acknowledged');
});

test('19 checks out the rental', async () => {
  await owner.goto(`${onlineBookingPath}/check-out`);
  await expect(main(owner)).toContainText('Handing over now is early.');
  await owner.getByLabel('Condition', { exact: true }).selectOption({ label: 'Good' });
  await owner.getByLabel('Accessories (optional)').fill('Battery, Charger, Strap');
  await owner.getByLabel('Notes on the hand-over (optional)').fill('Checked with the customer.');

  // A photograph of the item as it leaves. "Take photo" opens the camera on a
  // phone; here the picture is handed to the same control directly.
  await expect(owner.getByRole('button', { name: 'Take photo' })).toBeVisible();
  await expect(owner.getByRole('button', { name: 'Upload photos' })).toBeVisible();
  await owner.getByLabel(/^Take a photograph of /).setInputFiles({
    name: 'handover.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
      'base64',
    ),
  });
  await expect(owner.getByRole('img', { name: /handover\.png$/ })).toBeVisible();
  await expect(main(owner)).toContainText('1 of 20 added');

  await owner.getByRole('button', { name: 'Hand over' }).click();
  const dialog = await openDialog(owner, `Hand over ${onlineReference}?`);
  await dialog.getByRole('button', { name: 'Hand over' }).click();

  await owner.waitForURL(/\/app\/rentals\/[0-9a-f-]{36}$/);
  rentalPath = new URL(owner.url()).pathname;
  await expect(owner.getByRole('heading', { name: onlineReference, level: 1 })).toBeVisible();
  await expect(main(owner)).toContainText('Out');
  await expect(main(owner)).toContainText('Condition: Good. With Battery, Charger, Strap');
  // The photograph is kept with the hand-over.
  await expect(main(owner)).toContainText('handover.png');
  await expect(owner.getByRole('link', { name: 'Take back' })).toBeVisible();

  await owner.goto('/app/rentals');
  await expect(owner.getByRole('row').filter({ hasText: onlineReference })).toContainText('Out');

  await customer.goto(`/${slug}/account/bookings`);
  await showCustomerBookings('Out now');
  await expect(customer.getByRole('link').filter({ hasText: onlineReference })).toBeVisible();
});

test('20 extends the rental by a day', async () => {
  await owner.goto(rentalPath);
  await owner.getByRole('button', { name: 'Extend' }).click();
  const dialog = await openDialog(owner, `Extend ${onlineReference}`);
  await dialog.getByLabel('New time due back').fill(extendedTo.at('09:00'));
  await dialog.getByLabel('Reason (optional)').fill('Customer asked for one more day');
  await dialog.getByRole('button', { name: 'Extend rental' }).click();
  await expect(dialog).toBeHidden();

  const extensions = main(owner);
  await expect(extensions).toContainText('Customer asked for one more day');
  await expect(
    owner.getByRole('row', { name: /^Extension Extended from .* ₱1,500\.00 Owed/ }),
  ).toBeVisible();
  await expect(owner.getByRole('row', { name: /^Extension Extended from/ })).toContainText(
    extendedTo.shown,
  );
  await expect(financeRow(owner, /^Total ₱3,000\.00 ₱1,500\.00 ₱1,500\.00/)).toBeVisible();
});

test('21–23 returns the rental late, records damage, and charges the late fee', async () => {
  // Setup without a screen: only the clock makes a rental late. The rental is
  // moved back in time in the database, as the API's own tests do, so that it
  // is in its third late hour.
  await makeRentalLate(idFromUrl(owner), 3);

  await owner.goto(`${rentalPath}/check-in`);
  await expect(owner.getByRole('heading', { name: 'Take back', level: 1 })).toBeVisible();
  await expect(main(owner)).toContainText('Overdue');
  await expect(main(owner)).toContainText('2 hours 30 minutes late');
  // 100 per started hour late, three hours started.
  await expect(
    main(owner).getByRole('listitem').filter({ hasText: 'CAM-00' }).filter({ hasText: '₱300.00' }),
  ).toBeVisible();

  await owner.getByLabel('After the return').selectOption({ label: 'Damaged' });
  await owner.getByLabel('Condition', { exact: true }).selectOption({ label: 'Fair' });
  await owner.getByRole('button', { name: 'Record damage' }).click();
  const damage = owner.getByRole('group', { name: 'Damage' });
  await damage.getByLabel('Severity').selectOption({ label: 'Moderate' });
  await damage.getByLabel('What is damaged').fill('Cracked lens hood');
  await damage.getByLabel('Estimated cost (PHP, optional)').fill('800');
  await damage.getByLabel('Charge the customer (PHP, optional)').fill('500');
  await owner
    .getByLabel('Notes on the return (optional)')
    .fill('Returned by the customer in person.');

  await owner.getByRole('button', { name: 'Take back' }).click();
  const dialog = await openDialog(owner, `Take back ${onlineReference}?`);
  await expect(dialog).toContainText('A late fee of about ₱300.00 is added');
  await dialog.getByRole('button', { name: 'Take back' }).click();

  await owner.waitForURL(/\/app\/rentals\/[0-9a-f-]{36}$/);
  await expect(main(owner)).toContainText('Returned');
  await expect(main(owner)).toContainText('Moderate damage');
  await expect(main(owner)).toContainText(/Estimated cost\s*₱800\.00\s*·\s*Charged\s*₱500\.00/);
  await expect(
    owner.getByRole('row', { name: /^Damage CAM-00\d: Cracked lens hood .* ₱500\.00 Owed/ }),
  ).toBeVisible();
  await expect(
    owner.getByRole('row', { name: /^Late fee CAM-00\d: returned late .* ₱300\.00 Owed/ }),
  ).toBeVisible();
  await expect(main(owner)).toContainText(/Total of these charges\s*₱2,300\.00/);
  await expect(financeRow(owner, /^Total ₱3,800\.00 ₱1,500\.00 ₱2,300\.00/)).toBeVisible();
});

test('24 deducts the damage charge and the late fee from the deposit', async () => {
  await owner.goto(rentalPath);
  await useDeposit(owner, /^Damage:/, '500.00');
  await useDeposit(owner, /^Late fee:/, '300.00');

  await expect(
    financeRow(owner, /^Security deposit .*Collected ₱2,000\.00 · used ₱800\.00 · refunded ₱0\.00/),
  ).toContainText(/₱1,200\.00\s*held now/);
  await expect(financeRow(owner, /^Damage: .* ₱500\.00 ₱500\.00 ₱0\.00/)).toBeVisible();
  await expect(financeRow(owner, /^Late fee: .* ₱300\.00 ₱300\.00 ₱0\.00/)).toBeVisible();
  await expect(main(owner)).toContainText('−₱500.00');
  await expect(main(owner)).toContainText('−₱300.00');
});

test('25 refunds the rest of the deposit', async () => {
  await owner.goto(rentalPath);
  await owner.getByRole('button', { name: 'Refund', exact: true }).click();
  const dialog = await openDialog(owner, `Refund for ${onlineReference}`);
  await selectOptionMatching(
    dialog.getByLabel('What to pay back'),
    /^Security deposit, from the cash payment/,
  );
  await expect(dialog.getByLabel('Amount (PHP)')).toHaveValue('1200.00');
  await dialog.getByLabel('Reason').fill('Rental finished; rest of the deposit returned');
  await dialog.getByRole('button', { name: 'Record refund' }).click();
  await expectToast(owner, 'Refund recorded');
  await expect(dialog).toBeHidden();

  await expect(
    financeRow(
      owner,
      /^Security deposit .*Collected ₱2,000\.00 · used ₱800\.00 · refunded ₱1,200\.00/,
    ),
  ).toContainText(/₱0\.00\s*held now/);
  await expect(main(owner)).toContainText(/Security deposit\s*Paid back\s*₱1,200\.00/);
  await expect(main(owner)).toContainText(/Refunded\s*−₱1,200\.00/);
});

test('26 completes the transaction: the extension is paid and nothing is owed', async () => {
  await owner.goto(rentalPath);
  await takePayment(owner, '1500', '1500.00');
  await expect(financeRow(owner, /^Total ₱3,800\.00 ₱3,800\.00 ₱0\.00/)).toBeVisible();
  await expect(owner.getByRole('button', { name: 'Take payment' })).toHaveCount(0);

  await owner.goto(onlineBookingPath);
  await expect(owner.getByRole('heading', { name: onlineReference, level: 1 })).toBeVisible();
  await expect(main(owner)).toContainText('Completed');
  await expect(main(owner)).toContainText(/changed from\s*Checked out\s*to\s*Completed/);
  await expect(owner.getByRole('link', { name: 'See the rental' })).toBeVisible();

  await owner.goto('/app/bookings');
  await expect(owner.getByRole('row').filter({ hasText: onlineReference })).toContainText(
    'Completed',
  );

  // The customer sees the same in their account.
  await customer.goto(`/${slug}/account/bookings`);
  await showCustomerBookings('Past');
  const card = customer.getByRole('link').filter({ hasText: onlineReference });
  await expect(card).toContainText('Completed');
});

test('27 verifies inventory: the damaged unit is held back, the other stays bookable', async () => {
  await owner.goto('/app/assets');
  const rows = owner.getByRole('row').filter({ hasText: PRODUCT });
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: 'Damaged' })).toHaveCount(1);
  await expect(rows.filter({ hasText: 'Available' })).toHaveCount(1);

  await owner.goto(productPath);
  await expect(main(owner)).toContainText('1 of 2 available');

  // Only the unit held by the staff booking is left, so nothing more can be booked for that period.
  await staff.goto('/app/bookings/new');
  await staff.getByLabel('Starts', { exact: true }).fill(start.at('09:00'));
  await staff.getByLabel('Ends', { exact: true }).fill(end.at('09:00'));
  const item = staff.getByRole('group', { name: 'Item 1' });
  await staff.getByLabel('Add a product').fill(PRODUCT);
  await staff.getByRole('option', { name: PRODUCT }).click();
  await expect(item.getByRole('status')).toContainText('Not available');

  // The inventory dashboard counts the same units: the two cameras, one of them damaged.
  await owner.goto('/app/inventory');
  const dashboard = owner.getByRole('region', { name: 'Inventory dashboard' });
  const tile = (label: string) =>
    dashboard
      .locator('div')
      .filter({ has: owner.getByRole('link', { name: label, exact: true }) })
      .last();
  await expect(tile('Total units')).toContainText('2');
  await expect(tile('Out of service')).toContainText('1');
  const outOfService = dashboard.locator('#out-of-service');
  await expect(outOfService.getByRole('listitem')).toHaveCount(1);
  await expect(outOfService.getByRole('listitem')).toContainText(/CAM-00[12]/);
  await expect(outOfService.getByRole('listitem')).toContainText('Damaged');
  await expect(dashboard.getByRole('link', { name: CATEGORY })).toBeVisible();
  await expect(dashboard.getByRole('link', { name: PRODUCT }).first()).toBeVisible();
  // The chart can be read as a table, a month a row.
  await dashboard.getByText('3M', { exact: true }).click();
  await dashboard.getByRole('button', { name: 'Show as a table' }).click();
  await expect(dashboard.getByRole('table').getByRole('row')).toHaveCount(4);
  await dashboard.getByRole('link', { name: 'View all' }).click();
  await expect(owner.getByRole('tab', { name: 'Movements' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test('28 verifies the financial ledger: balanced, with deposits kept apart from income', async () => {
  await owner.goto('/app/finance/ledger');
  await expect(main(owner)).toContainText('Balanced: debits equal credits');
  const account = (name: RegExp) => owner.getByRole('row', { name });
  await expect(account(/^1000 Cash on hand Asset ₱5,000\.00 ₱1,200\.00 ₱3,800\.00/)).toBeVisible();
  await expect(
    account(/^2000 Customer deposits held Liability ₱2,000\.00 ₱2,000\.00 ₱0\.00/),
  ).toBeVisible();
  await expect(account(/^4000 Rental revenue Income ₱0\.00 ₱3,000\.00 ₱3,000\.00/)).toBeVisible();
  await expect(account(/^4100 Late fees Income ₱0\.00 ₱300\.00 ₱300\.00/)).toBeVisible();
  await expect(
    account(/^4200 Damage and loss recoveries Income ₱0\.00 ₱500\.00 ₱500\.00/),
  ).toBeVisible();
  await expect(account(/^Total ₱7,000\.00 ₱7,000\.00/)).toBeVisible();
  // Three payments, two uses of the deposit, one refund.
  await expect(owner.getByRole('navigation', { name: 'Pagination' })).toContainText('6 records');

  await owner.goto('/app/finance');
  const figures = main(owner);
  await expect(figures).toContainText(/Collected\s*₱5,000\.00/);
  await expect(figures).toContainText(/Income\s*₱3,800\.00/);
  await expect(figures).toContainText(/Refunded\s*₱1,200\.00/);
  // The staff booking has not been paid.
  await expect(figures).toContainText(/Owed to you now\s*₱3,500\.00/);
  await expect(figures).toContainText(/Held now, owed back to customers\s*₱0\.00/);
});

test('29 generates reports from the recorded data', async () => {
  await owner.goto('/app/reports');
  const bookings = owner.getByRole('tabpanel', { name: 'Bookings' });
  await expect(bookings).toContainText(/Bookings created\s*2/);
  await expect(bookings).toContainText(/Booked value\s*₱3,000\.00/);

  // The table behind the screen can be downloaded; it carries both bookings.
  const csvLink = await bookings.getByRole('link', { name: 'Download CSV' }).getAttribute('href');
  expect(csvLink).toBeTruthy();
  const csv = await owner.request.get(csvLink!);
  expect(csv.status()).toBe(200);
  expect(csv.headers()['content-type']).toContain('text/csv');
  const csvText = await csv.text();
  expect(csvText).toContain(onlineReference);
  expect(csvText).toContain(staffReference);

  await owner.getByRole('tab', { name: 'Rentals' }).click();
  const rentals = owner.getByRole('tabpanel', { name: 'Rentals' });
  await expect(rentals).toContainText(/Handed over\s*1/);
  await expect(rentals).toContainText('1 of them came back late');
  await expect(rentals).toContainText(/Extensions\s*1/);
  await expect(rentals).toContainText(/Damage reports\s*1/);
  await expect(rentals).toContainText(/Late fees charged\s*₱300\.00/);

  await owner.getByRole('tab', { name: 'Stock & usage' }).click();
  const stock = owner.getByRole('tabpanel', { name: 'Stock & usage' });
  await expect(stock).toContainText(/Available\s*1/);
  await expect(stock).toContainText(/Damaged\s*1/);
  await expect(stock.getByRole('row').filter({ hasText: PRODUCT })).toContainText(CATEGORY);

  await owner.getByRole('tab', { name: 'Customers' }).click();
  const customers = owner.getByRole('tabpanel', { name: 'Customers' });
  await expect(customers).toContainText(/New customers\s*2/);
  await expect(customers.getByRole('row').filter({ hasText: 'Carla Customer' })).toContainText(
    '₱1,500.00',
  );

  await owner.getByRole('tab', { name: 'Money' }).click();
  const money = owner.getByRole('tabpanel', { name: 'Money' });
  await expect(money).toContainText(/Collected\s*₱5,000\.00/);
  await expect(money).toContainText(/Total income\s*₱3,800\.00/);
  await expect(money).toContainText(/Used for charges in the period\s*₱800\.00/);
  await expect(money).toContainText(/Refunded in the period\s*₱1,200\.00/);
  await expect(money).toContainText(/Total penalties\s*₱800\.00/);
  await expect(money.getByRole('row').filter({ hasText: 'Main branch' })).toContainText(
    '₱3,800.00',
  );

  await owner.getByRole('tab', { name: 'Analytics' }).click();
  const analytics = owner.getByRole('tabpanel', { name: 'Analytics' });
  await expect(analytics).toContainText(/Average booking\s*₱1,500\.00/);
  await expect(analytics.getByRole('row').filter({ hasText: PRODUCT }).first()).toBeVisible();

  // The dashboard reads the same records.
  await owner.goto('/app');
  await expect(main(owner)).toContainText(/Revenue\s*₱3,800\.00/);
});

test('30 uses the AI assistant in heuristic mode', async () => {
  await owner.goto('/app/assistant');
  await owner.getByLabel('Your question').fill('How much revenue did we make this month?');
  await owner.getByRole('button', { name: 'Ask', exact: true }).click();

  const log = owner.getByRole('log', { name: 'Questions and answers' });
  await expect(log).toContainText('You asked: How much revenue did we make this month?');
  await expect(log).toContainText('Revenue this month is PHP 3,800.00');
  await expect(log).toContainText('PHP 3,000.00 from rentals');
  await expect(log).toContainText('PHP 300.00 late fees');
  await expect(log).toContainText('PHP 500.00 damage recoveries');
  await expect(log).toContainText('built-in rules');

  // The assistant answers a member with what that member may see. The employee
  // manages rentals but has no access to the financial reports.
  await staff.goto('/app/assistant');
  const staffLog = staff.getByRole('log', { name: 'Questions and answers' });
  await staff.getByLabel('Your question').fill('Which rentals are overdue?');
  await staff.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(staffLog).toContainText('No rentals are overdue right now.');

  await staff.getByLabel('Your question').fill('How much revenue did we make this month?');
  await staff.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(staffLog).toContainText('Your role does not include access to');
  await expect(staffLog).not.toContainText('PHP 3,800.00');
});
