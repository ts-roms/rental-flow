import type {
  BillingInterval,
  InvoiceInfo,
  SubscriptionPaymentMethod,
  SubscriptionStatus,
  TenantStatus,
} from '@rentflow/types';
import { Badge, type BadgeProps } from '@rentflow/ui';

type Variant = BadgeProps['variant'];

export const SUBSCRIPTION_STATUS: Record<SubscriptionStatus, { label: string; variant: Variant }> =
  {
    TRIALING: { label: 'Trial', variant: 'info' },
    ACTIVE: { label: 'Active', variant: 'success' },
    PAST_DUE: { label: 'Past due', variant: 'warning' },
    CANCELLED: { label: 'Cancelled', variant: 'neutral' },
    EXPIRED: { label: 'Expired', variant: 'danger' },
  };

export const TENANT_STATUS: Record<TenantStatus, { label: string; variant: Variant }> = {
  PENDING: { label: 'Pending approval', variant: 'info' },
  ACTIVE: { label: 'Active', variant: 'success' },
  SUSPENDED: { label: 'Suspended', variant: 'warning' },
  ARCHIVED: { label: 'Archived', variant: 'neutral' },
};

export const INTERVAL_LABELS: Record<BillingInterval, string> = {
  MONTHLY: 'Monthly',
  ANNUAL: 'Annual',
};

/** Completes "price per …". */
export const INTERVAL_UNITS: Record<BillingInterval, string> = {
  MONTHLY: 'month',
  ANNUAL: 'year',
};

export const PAYMENT_METHOD_LABELS: Record<SubscriptionPaymentMethod, string> = {
  CASH: 'Cash',
  BANK_TRANSFER: 'Bank transfer',
  GATEWAY: 'Payment gateway',
  OTHER: 'Other',
};

export function SubscriptionStatusBadge({ status }: { status: SubscriptionStatus }) {
  const { label, variant } = SUBSCRIPTION_STATUS[status];
  return <Badge variant={variant}>{label}</Badge>;
}

export function TenantStatusBadge({ status }: { status: TenantStatus }) {
  const { label, variant } = TENANT_STATUS[status];
  return <Badge variant={variant}>{label}</Badge>;
}

export function InvoiceStatusBadge({
  invoice,
}: {
  invoice: Pick<InvoiceInfo, 'status' | 'overdue'>;
}) {
  if (invoice.status === 'PAID') return <Badge variant="success">Paid</Badge>;
  if (invoice.status === 'VOID') return <Badge variant="neutral">Void</Badge>;
  if (invoice.overdue) return <Badge variant="danger">Overdue</Badge>;
  return <Badge variant="info">Open</Badge>;
}
