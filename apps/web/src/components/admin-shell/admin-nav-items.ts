import { Building2, History, LayoutDashboard, Package, Receipt, Settings } from 'lucide-react';
import type { Crumb } from '@/components/page-header';
import type { NavItem } from '@/components/app-shell/nav-items';
import { ADMIN_HOME } from '@/lib/navigation';

/** Every item is open to any platform administrator, which the shell has already checked. */
export const ADMIN_NAV_ITEMS: readonly NavItem[] = [
  { href: ADMIN_HOME, label: 'Dashboard', icon: LayoutDashboard },
  { href: '/admin/tenants', label: 'Tenants', icon: Building2 },
  { href: '/admin/plans', label: 'Plans', icon: Package },
  { href: '/admin/invoices', label: 'Invoices', icon: Receipt },
  { href: '/admin/settings', label: 'Settings', icon: Settings },
  { href: '/admin/audit', label: 'Audit log', icon: History },
];

/** First breadcrumb of every platform administration page. */
export const ADMIN_ROOT: Crumb = { href: ADMIN_HOME, label: 'Dashboard' };
