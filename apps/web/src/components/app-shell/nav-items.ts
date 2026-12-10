import type { AuthContext, FeatureKey, PermissionKey } from '@rentflow/types';
import {
  ArrowLeftRight,
  Banknote,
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
}

/** The inbox of what customers asked for. Its item carries the count of waiting requests. */
export const REQUESTS_HREF = '/app/requests';

export const NAV_ITEMS: readonly NavItem[] = [
  { href: APP_HOME, label: 'Overview', icon: LayoutDashboard },
  { href: '/app/bookings', label: 'Bookings', icon: BookOpenCheck, permission: 'bookings.read' },
  {
    href: REQUESTS_HREF,
    label: 'Customer requests',
    icon: Inbox,
    permission: 'bookings.read',
  },
  { href: '/app/rentals', label: 'Rentals', icon: ArrowLeftRight, permission: 'rentals.read' },
  { href: '/app/payments', label: 'Payments', icon: Banknote, permission: 'payments.read' },
  { href: '/app/refunds', label: 'Refunds', icon: Undo2, permission: 'payments.read' },
  { href: '/app/finance', label: 'Finance', icon: LineChart, permission: 'finance.read' },
  { href: '/app/finance/ledger', label: 'Ledger', icon: BookText, permission: 'finance.read' },
  { href: '/app/calendar', label: 'Calendar', icon: CalendarDays, permission: 'bookings.read' },
  { href: '/app/customers', label: 'Customers', icon: Contact, permission: 'customers.read' },
  { href: '/app/categories', label: 'Categories', icon: FolderTree, permission: 'catalog.read' },
  { href: '/app/products', label: 'Products', icon: Package, permission: 'catalog.read' },
  { href: '/app/assets', label: 'Assets', icon: ScanBarcode, permission: 'inventory.read' },
  { href: '/app/inventory', label: 'Inventory', icon: Boxes, permission: 'inventory.read' },
  {
    href: '/app/resources',
    label: 'Resources',
    icon: CalendarClock,
    permission: 'inventory.read',
  },
  {
    href: '/app/maintenance',
    label: 'Maintenance',
    icon: Wrench,
    permission: 'maintenance.read',
  },
  { href: '/app/pricing', label: 'Pricing', icon: Tags, permission: 'pricing.read' },
  {
    href: '/app/rental-rules',
    label: 'Rental rules',
    icon: ClipboardList,
    permission: 'pricing.read',
  },
  {
    href: '/app/agreement-wording',
    label: 'Agreement wording',
    icon: FileText,
    permission: 'rentals.read',
  },
  { href: '/app/branches', label: 'Branches', icon: Store, permission: 'branches.read' },
  { href: '/app/team', label: 'Team', icon: Users, permission: 'members.read' },
  { href: '/app/roles', label: 'Roles', icon: UserCog, permission: 'roles.read' },
  { href: '/app/settings', label: 'Settings', icon: Settings, permission: 'settings.read' },
  { href: '/app/storefront', label: 'Public site', icon: Globe, permission: 'settings.read' },
  {
    href: '/app/notification-settings',
    label: 'Notification settings',
    icon: BellRing,
    permission: 'notifications.read',
  },
  { href: '/app/billing', label: 'Billing', icon: CreditCard, permission: 'billing.read' },
  {
    href: '/app/audit',
    label: 'Audit log',
    icon: History,
    permission: 'audit.read',
    feature: 'audit_log',
  },
  { href: '/app/security', label: 'Security', icon: ShieldCheck },
];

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
