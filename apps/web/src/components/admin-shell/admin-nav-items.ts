import { Building2, History, LayoutDashboard, Package, Receipt, Settings } from 'lucide-react';
import type { Crumb } from '@/components/page-header';
import type { NavItem } from '@/components/app-shell/nav-items';
import { ADMIN_HOME } from '@/lib/navigation';

/** Every item is open to any platform administrator, which the shell has already checked. */
export const ADMIN_NAV_ITEMS: readonly NavItem[] = [
  {
    href: ADMIN_HOME,
    label: 'Dashboard',
    icon: LayoutDashboard,
    description: 'Businesses, subscriptions, and billing across RentFlow.',
  },
  {
    href: '/admin/tenants',
    label: 'Tenants',
    icon: Building2,
    description:
      'Every business registered on RentFlow, and approving, suspending, or archiving them.',
  },
  {
    href: '/admin/plans',
    label: 'Plans',
    icon: Package,
    description: 'The subscription plans businesses can be on.',
  },
  {
    href: '/admin/invoices',
    label: 'Invoices',
    icon: Receipt,
    description: 'Subscription invoices across every business.',
  },
  {
    href: '/admin/settings',
    label: 'Settings',
    icon: Settings,
    description: 'Rules that apply to every business on RentFlow.',
  },
  {
    href: '/admin/audit',
    label: 'Audit log',
    icon: History,
    description: 'A record of sign-ins and changes across every business and the platform.',
  },
];

/** First breadcrumb of every platform administration page. */
export const ADMIN_ROOT: Crumb = { href: ADMIN_HOME, label: 'Dashboard' };
