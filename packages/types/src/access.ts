/**
 * The permission catalogue. This is the single source of truth: `pnpm db:seed`
 * copies it into the `permissions` table, API guards check these keys, and the
 * web app builds navigation from them.
 *
 * Each phase adds the permissions for the modules it builds.
 */
export const PERMISSIONS = {
  'tenant.read': { module: 'Business', description: 'View business details' },
  'tenant.manage_owners': {
    module: 'Business',
    description: 'Grant or remove the Owner role and manage other owners',
  },
  'members.read': { module: 'Team', description: 'View team members and invitations' },
  'members.invite': { module: 'Team', description: 'Invite people and revoke invitations' },
  'members.update': { module: 'Team', description: 'Change member roles and suspend members' },
  'members.remove': { module: 'Team', description: 'Remove members from the business' },
  'roles.read': { module: 'Roles', description: 'View roles and their permissions' },
  'roles.manage': {
    module: 'Roles',
    description: 'Change what roles may do, and create and delete custom roles',
  },
  'audit.read': { module: 'Audit', description: 'View the audit log' },
  'settings.read': {
    module: 'Settings',
    description: 'View business profile, hours, and policies',
  },
  'settings.manage': {
    module: 'Settings',
    description: 'Change business profile, tax, hours, holidays, and policies',
  },
  'branches.read': { module: 'Branches', description: 'View branches' },
  'branches.manage': { module: 'Branches', description: 'Create, edit, and deactivate branches' },
  'billing.read': { module: 'Billing', description: 'View the subscription and invoices' },
  'billing.manage': { module: 'Billing', description: 'Change or cancel the subscription' },
  'catalog.read': { module: 'Catalogue', description: 'View categories and products' },
  'catalog.manage': {
    module: 'Catalogue',
    description: 'Create, edit, and archive categories, attributes, and products',
  },
  'inventory.read': {
    module: 'Inventory',
    description: 'View assets, stock, resources, and stock movements',
  },
  'inventory.manage': {
    module: 'Inventory',
    description: 'Register assets and resources, adjust and transfer stock, retire assets',
  },
  'pricing.read': {
    module: 'Pricing',
    description: 'View rates, pricing rules, rental rules, and price quotes',
  },
  'pricing.manage': {
    module: 'Pricing',
    description:
      'Change rates, pricing rules, add-ons, discount codes, rental rules, and blackout dates',
  },
  'customers.read': { module: 'Customers', description: 'View customers' },
  'customers.manage': {
    module: 'Customers',
    description: 'Add, edit, block, and archive customers',
  },
  'bookings.read': {
    module: 'Bookings',
    description: 'View bookings, the calendar, and availability',
  },
  'bookings.create': { module: 'Bookings', description: 'Create bookings and add notes' },
  'bookings.manage': {
    module: 'Bookings',
    description:
      'Confirm, reject, cancel, and reschedule bookings, block time, and book outside the rental rules',
  },
  'rentals.read': {
    module: 'Rentals',
    description: 'View rentals, agreements, inspections, and their files',
  },
  'rentals.process': {
    module: 'Rentals',
    description: 'Hand over and take back rentals, record inspections, issue agreements',
  },
  'rentals.manage': {
    module: 'Rentals',
    description:
      'Extend rentals, add and waive charges, and hand over without an acknowledged agreement',
  },
  'contracts.manage': {
    module: 'Rentals',
    description: 'Change the wording of the rental agreement',
  },
  'payments.read': {
    module: 'Payments',
    description: 'View payments, deposits, refunds, and what each booking owes',
  },
  'payments.record': {
    module: 'Payments',
    description: 'Take payments and issue receipts',
  },
  'payments.verify': {
    module: 'Payments',
    description: 'Confirm or reject bank transfers and e-wallet payments',
  },
  'payments.refund': {
    module: 'Payments',
    description: 'Refund payments, and deduct from or refund security deposits',
  },
  'finance.read': {
    module: 'Payments',
    description: 'View the financial ledger and financial reports',
  },
  'maintenance.read': {
    module: 'Maintenance',
    description: 'View maintenance requests, work orders, and schedules',
  },
  'maintenance.manage': {
    module: 'Maintenance',
    description: 'Report problems, plan and carry out maintenance work, and record its costs',
  },
  'notifications.read': {
    module: 'Notifications',
    description: 'View notification settings and the log of messages sent',
  },
  'notifications.manage': {
    module: 'Notifications',
    description: 'Switch notifications on and off, change their wording, and resend failed ones',
  },
  'reports.read': {
    module: 'Reports',
    description: 'View booking, rental, inventory, maintenance, and customer reports',
  },
  'ai.use': {
    module: 'Assistant',
    description: 'Ask the assistant about records this person can already see',
  },
} as const satisfies Record<string, { module: string; description: string }>;

export type PermissionKey = keyof typeof PERMISSIONS;

export const PERMISSION_KEYS = Object.keys(PERMISSIONS) as PermissionKey[];

export function isPermissionKey(value: string): value is PermissionKey {
  return Object.hasOwn(PERMISSIONS, value);
}

/** Tenant roles created for every tenant. SUPER_ADMIN is a platform flag, not a tenant role. */
export const SYSTEM_ROLE_KEYS = [
  'TENANT_OWNER',
  'TENANT_ADMIN',
  'BRANCH_MANAGER',
  'RENTAL_MANAGER',
  'INVENTORY_MANAGER',
  'CASHIER',
  'STAFF',
  'ACCOUNTANT',
  'CUSTOMER',
] as const;

export type SystemRoleKey = (typeof SYSTEM_ROLE_KEYS)[number];

/**
 * Built-in roles whose permissions never change. Owner and Administrator stay
 * whole so a business cannot lock itself out of its own settings, and Customer
 * is not a staff role.
 */
export const FIXED_ROLE_KEYS: readonly SystemRoleKey[] = [
  'TENANT_OWNER',
  'TENANT_ADMIN',
  'CUSTOMER',
];

export function isSystemRoleKey(value: string): value is SystemRoleKey {
  return (SYSTEM_ROLE_KEYS as readonly string[]).includes(value);
}

export interface SystemRoleTemplate {
  name: string;
  description: string;
  permissions: readonly PermissionKey[];
}

const ADMIN_PERMISSIONS = PERMISSION_KEYS.filter((key) => key !== 'tenant.manage_owners');

export const SYSTEM_ROLES: Record<SystemRoleKey, SystemRoleTemplate> = {
  TENANT_OWNER: {
    name: 'Owner',
    description: 'Full control of the business, including other owners.',
    permissions: PERMISSION_KEYS,
  },
  TENANT_ADMIN: {
    name: 'Administrator',
    description: 'Full control of the business except managing owners.',
    permissions: ADMIN_PERMISSIONS,
  },
  BRANCH_MANAGER: {
    name: 'Branch manager',
    description: 'Runs day-to-day operations of a branch.',
    permissions: [
      'tenant.read',
      'ai.use',
      'reports.read',
      'members.read',
      'roles.read',
      'settings.read',
      'branches.read',
      'catalog.read',
      'inventory.read',
      'inventory.manage',
      'pricing.read',
      'customers.read',
      'customers.manage',
      'bookings.read',
      'bookings.create',
      'bookings.manage',
      'rentals.read',
      'rentals.process',
      'rentals.manage',
      'contracts.manage',
      'payments.read',
      'payments.record',
      'payments.verify',
      'payments.refund',
      'finance.read',
      'maintenance.read',
      'maintenance.manage',
      'notifications.read',
    ],
  },
  RENTAL_MANAGER: {
    name: 'Rental manager',
    description: 'Manages bookings and rental transactions.',
    permissions: [
      'tenant.read',
      'ai.use',
      'reports.read',
      'branches.read',
      'catalog.read',
      'inventory.read',
      'pricing.read',
      'customers.read',
      'customers.manage',
      'bookings.read',
      'bookings.create',
      'bookings.manage',
      'rentals.read',
      'rentals.process',
      'rentals.manage',
      'contracts.manage',
      'payments.read',
      'payments.record',
      'maintenance.read',
      'maintenance.manage',
    ],
  },
  INVENTORY_MANAGER: {
    name: 'Inventory manager',
    description: 'Manages products, assets, and stock.',
    permissions: [
      'tenant.read',
      'ai.use',
      'reports.read',
      'branches.read',
      'catalog.read',
      'catalog.manage',
      'inventory.read',
      'inventory.manage',
      'pricing.read',
      'bookings.read',
      'rentals.read',
      'maintenance.read',
      'maintenance.manage',
    ],
  },
  CASHIER: {
    name: 'Cashier',
    description: 'Takes payments and issues receipts.',
    permissions: [
      'tenant.read',
      'ai.use',
      'branches.read',
      'catalog.read',
      'inventory.read',
      'pricing.read',
      'customers.read',
      'bookings.read',
      'rentals.read',
      'payments.read',
      'payments.record',
    ],
  },
  STAFF: {
    name: 'Staff',
    description: 'Assists with bookings and rentals.',
    permissions: [
      'tenant.read',
      'ai.use',
      'branches.read',
      'catalog.read',
      'inventory.read',
      'pricing.read',
      'customers.read',
      'customers.manage',
      'bookings.read',
      'bookings.create',
      'rentals.read',
      'rentals.process',
      'payments.read',
      'maintenance.read',
    ],
  },
  ACCOUNTANT: {
    name: 'Accountant',
    description: 'Reviews financial records.',
    permissions: [
      'tenant.read',
      'ai.use',
      'reports.read',
      'audit.read',
      'billing.read',
      'pricing.read',
      'customers.read',
      'bookings.read',
      'rentals.read',
      'payments.read',
      'payments.verify',
      'payments.refund',
      'finance.read',
    ],
  },
  CUSTOMER: {
    name: 'Customer',
    description: 'A customer of the business. Has no staff access.',
    permissions: [],
  },
};

/**
 * True when `actor` holds every permission in `target`.
 * The rule behind every grant: nobody can give, or act on, more than they hold.
 */
export function coversPermissions(
  actor: ReadonlySet<string> | readonly string[],
  target: readonly string[],
): boolean {
  const held = actor instanceof Set ? actor : new Set(actor);
  return target.every((permission) => held.has(permission));
}
