import type { AuthContext, FeatureKey, PermissionKey } from '@rentflow/types';
import {
  ArrowLeftRight,
  Banknote,
  BarChart3,
  BellRing,
  BookText,
  BookOpenCheck,
  Boxes,
  CalendarClock,
  CalendarDays,
  Contact,
  ClipboardList,
  CreditCard,
  FileText,
  FolderTree,
  Globe,
  History,
  Inbox,
  LayoutDashboard,
  LineChart,
  Package,
  ScanBarcode,
  Undo2,
  Settings,
  ShieldCheck,
  Sparkles,
  Store,
  Tags,
  UserCog,
  Users,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { APP_HOME } from '@/lib/navigation';

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** The permission needed to see the item. Items without one are shown to everyone. */
  permission?: PermissionKey;
  /** The plan feature the page depends on. */
  feature?: FeatureKey;
  /** A count shown beside the label when it is above zero, such as requests waiting. */
  badge?: number;
  /** The heading the item is listed under in the sidebar. Items without one lead the list. */
  section?: NavSection;
  /** One sentence on what the page is for, shown in the Help Center. */
  description?: string;
}

export type NavSection = 'Operations' | 'Catalog' | 'Money' | 'Setup' | 'Business';

/** The inbox of what customers asked for. Its item carries the count of waiting requests. */
export const REQUESTS_HREF = '/app/requests';

export const NAV_ITEMS: readonly NavItem[] = [
  {
    href: APP_HOME,
    label: 'Dashboard',
    icon: LayoutDashboard,
    description:
      "Today's figures for the business, what needs your attention, and what is coming up.",
  },
  {
    href: '/app/assistant',
    label: 'Assistant',
    icon: Sparkles,
    permission: 'ai.use',
    feature: 'ai_assistant',
    description:
      'Ask questions about your bookings, rentals, stock and money, and see suggestions worked out from your own records. It only reads: nothing changes unless you act.',
  },

  {
    href: '/app/bookings',
    label: 'Bookings',
    icon: BookOpenCheck,
    permission: 'bookings.read',
    section: 'Operations',
    description: 'Every reservation, from the first hold to the return.',
  },
  {
    href: '/app/calendar',
    label: 'Calendar',
    icon: CalendarDays,
    permission: 'bookings.read',
    section: 'Operations',
    description:
      'What is booked at a branch, by month or hour by hour, and time taken out of booking.',
  },
  {
    href: REQUESTS_HREF,
    label: 'Customer requests',
    icon: Inbox,
    permission: 'bookings.read',
    section: 'Operations',
    description:
      'What customers asked for on the public site: cancellations, changes of dates, extensions, and questions.',
  },
  {
    href: '/app/rentals',
    label: 'Rentals',
    icon: ArrowLeftRight,
    permission: 'rentals.read',
    section: 'Operations',
    description: 'What is out with customers, what is overdue, and what has come back.',
  },
  {
    href: '/app/customers',
    label: 'Customers',
    icon: Contact,
    permission: 'customers.read',
    section: 'Operations',
    description: 'The people and companies you rent to.',
  },

  {
    href: '/app/products',
    label: 'Products',
    icon: Package,
    permission: 'catalog.read',
    section: 'Catalog',
    description: 'Everything your business rents out.',
  },
  {
    href: '/app/assets',
    label: 'Assets',
    icon: ScanBarcode,
    permission: 'inventory.read',
    section: 'Catalog',
    description: 'Every individually tracked item, with its condition and status.',
  },
  {
    href: '/app/inventory',
    label: 'Inventory',
    icon: Boxes,
    permission: 'inventory.read',
    section: 'Catalog',
    description: 'Counted stock by branch, and the history of every change to stock and assets.',
  },
  {
    href: '/app/resources',
    label: 'Resources',
    icon: CalendarClock,
    permission: 'inventory.read',
    section: 'Catalog',
    description: 'Courts, rooms, and other things that are booked by time.',
  },
  {
    href: '/app/categories',
    label: 'Categories',
    icon: FolderTree,
    permission: 'catalog.read',
    section: 'Catalog',
    description: 'The kinds of things you rent out, and the details recorded for each.',
  },
  {
    href: '/app/maintenance',
    label: 'Maintenance',
    icon: Wrench,
    permission: 'maintenance.read',
    feature: 'maintenance',
    section: 'Catalog',
    description:
      'Problems reported with units, the work planned to fix and look after them, and what it costs.',
  },

  {
    href: '/app/payments',
    label: 'Payments',
    icon: Banknote,
    permission: 'payments.read',
    section: 'Money',
    description: 'Money received for bookings, and transfers still waiting to be checked.',
  },
  {
    href: '/app/refunds',
    label: 'Refunds',
    icon: Undo2,
    permission: 'payments.read',
    section: 'Money',
    description: 'Money paid back to customers: refunded payments and returned deposits.',
  },
  {
    href: '/app/finance',
    label: 'Finance',
    icon: LineChart,
    permission: 'finance.read',
    section: 'Money',
    description:
      'What came in, what was earned, what is held for customers, and what is still owed.',
  },
  {
    href: '/app/finance/ledger',
    label: 'Ledger',
    icon: BookText,
    permission: 'finance.read',
    section: 'Money',
    description: 'The double-entry record behind the finance figures, and its trial balance.',
  },
  {
    href: '/app/reports',
    label: 'Reports',
    icon: BarChart3,
    permission: 'reports.read',
    section: 'Money',
    description:
      'Bookings, rentals, how much each product is used, maintenance, customers and money over any period, with files to download.',
  },

  // Setup and Business are for whoever runs the business. Each page asks for
  // the permission to change what it shows, which only Owner and Administrator
  // hold unless a business gives it to another role. Day-to-day roles keep the
  // read permissions the rest of the app needs (prices, branches, agreements).
  {
    href: '/app/pricing',
    label: 'Pricing',
    icon: Tags,
    permission: 'pricing.manage',
    section: 'Setup',
    description:
      'Work out what a rental costs, and set the rules, extras, and discount codes that shape the price.',
  },
  {
    href: '/app/rental-rules',
    label: 'Rental rules',
    icon: ClipboardList,
    permission: 'pricing.manage',
    section: 'Setup',
    description: 'How long things can be rented, how far ahead, deposits, late fees, and refunds.',
  },
  {
    href: '/app/agreement-wording',
    label: 'Agreement wording',
    icon: FileText,
    permission: 'contracts.manage',
    section: 'Setup',
    description: 'The text every rental agreement is written from.',
  },
  {
    href: '/app/storefront',
    label: 'Public site',
    feature: 'public_site',
    icon: Globe,
    permission: 'settings.manage',
    section: 'Setup',
    description:
      'The website where customers see what you rent out, book, and follow their bookings.',
  },
  {
    href: '/app/notification-settings',
    label: 'Notification settings',
    icon: BellRing,
    permission: 'notifications.manage',
    section: 'Setup',
    description:
      'Which emails, text messages and in-app messages the business sends, and what was sent.',
  },

  {
    href: '/app/settings',
    label: 'Settings',
    icon: Settings,
    permission: 'settings.manage',
    section: 'Business',
    description: 'Your business profile, regional and tax settings, opening hours, and policies.',
  },
  {
    href: '/app/branches',
    label: 'Branches',
    icon: Store,
    permission: 'branches.manage',
    section: 'Business',
    description: 'The locations your business operates from.',
  },
  {
    href: '/app/team',
    label: 'Team',
    icon: Users,
    permission: 'members.update',
    section: 'Business',
    description: 'The people who work in this business, and invitations to join it.',
  },
  {
    href: '/app/roles',
    label: 'Roles',
    icon: UserCog,
    permission: 'roles.manage',
    section: 'Business',
    description: 'Roles decide what each member of the team can see and do.',
  },
  {
    href: '/app/billing',
    label: 'Billing',
    icon: CreditCard,
    permission: 'billing.read',
    section: 'Business',
    description: 'Your RentFlow subscription, usage, and invoices.',
  },
  {
    href: '/app/audit',
    label: 'Audit log',
    icon: History,
    permission: 'audit.read',
    feature: 'audit_log',
    section: 'Business',
    description: 'A record of sign-ins and changes made in this business.',
  },
  {
    href: '/app/security',
    label: 'Security',
    icon: ShieldCheck,
    section: 'Business',
    description: 'Where you are signed in, and your password.',
  },
];

/** Items in the order the sidebar lists them, under their headings. */
export function groupNavItems(
  items: readonly NavItem[],
): { section: NavSection | null; items: NavItem[] }[] {
  const groups: { section: NavSection | null; items: NavItem[] }[] = [];
  for (const item of items) {
    const section = item.section ?? null;
    const group = groups.find((entry) => entry.section === section);
    if (group) group.items.push(item);
    else groups.push({ section, items: [item] });
  }
  return groups;
}

/** The items this session may open: it holds the permission and the plan includes the feature. */
export function visibleNavItems(items: readonly NavItem[], session: AuthContext): NavItem[] {
  return items.filter(
    (item) =>
      (!item.permission || session.permissions.includes(item.permission)) &&
      (!item.feature || session.features.includes(item.feature)),
  );
}

/** `home` is the area's landing page, which is active only on an exact match. */
export function isActive(item: NavItem, pathname: string, home: string): boolean {
  if (item.href === home) return pathname === home;
  if (pathname === item.href) return true;
  if (!pathname.startsWith(`${item.href}/`)) return false;
  // A page with an item of its own (the ledger, under finance) lights up only that one.
  return !NAV_ITEMS.some(
    (other) =>
      other.href.startsWith(`${item.href}/`) &&
      (pathname === other.href || pathname.startsWith(`${other.href}/`)),
  );
}
