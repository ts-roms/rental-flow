import {
  PAYMENT_STATUS_LABELS,
  PAYMENT_TARGET_LABELS,
  REFUND_STATUS_LABELS,
  RENTAL_CHARGE_TYPE_LABELS,
  type ChargeRef,
  type PaymentStatus,
  type PaymentTarget,
  type RefundStatus,
} from '@rentflow/types';
import { Badge, type BadgeProps } from '@rentflow/ui';

type Variant = NonNullable<BadgeProps['variant']>;

const PAYMENT_STATUS_VARIANTS: Record<PaymentStatus, Variant> = {
  PENDING: 'warning',
  SUCCEEDED: 'success',
  FAILED: 'danger',
};

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  return <Badge variant={PAYMENT_STATUS_VARIANTS[status]}>{PAYMENT_STATUS_LABELS[status]}</Badge>;
}

const REFUND_STATUS_VARIANTS: Record<RefundStatus, Variant> = {
  PENDING: 'warning',
  SUCCEEDED: 'success',
  FAILED: 'danger',
};

export function RefundStatusBadge({ status }: { status: RefundStatus }) {
  return <Badge variant={REFUND_STATUS_VARIANTS[status]}>{REFUND_STATUS_LABELS[status]}</Badge>;
}

/** An extra charge in words: "Late fee: 2 hours late". */
export function chargeLabel(charge: Pick<ChargeRef, 'type' | 'description'>): string {
  const type = RENTAL_CHARGE_TYPE_LABELS[charge.type];
  return charge.description ? `${type}: ${charge.description}` : type;
}

/** What money was for: the rental charges, the deposit, or one named extra charge. */
export function targetLabel(targetType: PaymentTarget, charge: ChargeRef | null): string {
  return targetType === 'CHARGE' && charge
    ? chargeLabel(charge)
    : PAYMENT_TARGET_LABELS[targetType];
}

/** The name to show for whoever did something, when they may have left the team. */
export function personName(person: { name: string } | null): string {
  return person?.name ?? 'Someone no longer on the team';
}
