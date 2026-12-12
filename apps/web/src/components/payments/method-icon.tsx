import type { PaymentMethod, PaymentStatus } from '@rentflow/types';
import { cn } from '@rentflow/ui';
import { Banknote, CreditCard, Globe, Landmark, Wallet, type LucideIcon } from 'lucide-react';

const METHOD_ICONS: Record<PaymentMethod, LucideIcon> = {
  CASH: Banknote,
  BANK_TRANSFER: Landmark,
  E_WALLET: Wallet,
  CARD_TERMINAL: CreditCard,
  ONLINE: Globe,
};

/** A tile with the method's icon, coloured by how the money movement stands. */
export function MethodTile({ method, status }: { method: PaymentMethod; status: PaymentStatus }) {
  const Icon = METHOD_ICONS[method];
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex size-8 shrink-0 items-center justify-center rounded-lg',
        status === 'FAILED'
          ? 'bg-destructive/10 text-destructive'
          : status === 'PENDING'
            ? 'bg-warning/15 text-warning'
            : 'bg-success/15 text-success',
      )}
    >
      <Icon className="size-4" />
    </span>
  );
}
