import type { PriceBreakdown, QuoteAddOnLine } from '@rentflow/types';
import type { ReactNode } from 'react';
import { formatDuration, formatSignedPercent, formatUnits } from '@/components/pricing/labels';
import { formatMoney, formatPercent } from '@/lib/format';

function Line({
  label,
  amount,
  note,
  strong = false,
}: {
  label: ReactNode;
  amount: ReactNode;
  /** Small print under the label. */
  note?: ReactNode;
  strong?: boolean;
}) {
  return (
    <div
      className={`flex items-baseline justify-between gap-4 py-1.5 text-sm ${strong ? 'font-semibold' : ''}`}
    >
      <dt className="min-w-0 break-words">
        {label}
        {note && <span className="block text-xs font-normal text-muted-foreground">{note}</span>}
      </dt>
      <dd className="shrink-0 whitespace-nowrap text-right tabular-nums">{amount}</dd>
    </div>
  );
}

function addOnNote(line: QuoteAddOnLine): string | undefined {
  const per =
    line.pricingType === 'PER_HOUR'
      ? 'charged per hour'
      : line.pricingType === 'PER_DAY'
        ? 'charged per day'
        : line.pricingType === 'PERCENT'
          ? 'a percentage of the rental charge'
          : undefined;
  const quantity = line.quantity > 1 ? `× ${line.quantity.toLocaleString()}` : undefined;
  return [quantity, per].filter(Boolean).join(', ') || undefined;
}

/**
 * Every line of a price, in the order it is worked out: the rate, price
 * rules, discounts, add-ons, fees, tax, the deposit, and the total. The
 * figures are the server's; nothing is added up here.
 */
export function PriceBreakdownList({
  breakdown: b,
  totalLabel = 'Total to pay',
}: {
  breakdown: PriceBreakdown;
  totalLabel?: string;
}) {
  const money = (amount: string) => formatMoney(amount, b.currency);
  const hasDeposit = Number(b.deposit) !== 0;
  return (
    <dl className="divide-y divide-border">
      <div className="pb-1.5">
        {b.duration.parts.map((part, index) => (
          <Line
            key={`${part.unit}-${index}`}
            label={
              part.unit === 'FIXED'
                ? 'Fixed price for the booking'
                : `${formatUnits(part.count, part.unit)} × ${money(part.unitAmount)}`
            }
            amount={money(part.amount)}
          />
        ))}
        {b.quantity > 1 && (
          <Line
            label={`× ${b.quantity.toLocaleString()} units`}
            amount=""
            note="The lines above are for one unit."
          />
        )}
        <Line
          label="Base amount"
          note={`For ${formatDuration(b.duration.minutes)}`}
          amount={money(b.baseAmount)}
          strong
        />
      </div>

      {b.adjustments.length > 0 && (
        <div className="py-1.5">
          {b.adjustments.map((line, index) => (
            <Line
              key={line.sourceId ?? index}
              label={`${line.label} (${formatSignedPercent(line.percent)})`}
              note={`On ${formatDuration(line.minutes)} of the rental`}
              amount={money(line.amount)}
            />
          ))}
          <Line label="Subtotal" amount={money(b.subtotal)} strong />
        </div>
      )}

      {b.discounts.length > 0 && (
        <div className="py-1.5">
          {b.discounts.map((line, index) => (
            <Line
              key={line.sourceId ?? index}
              label={`Discount: ${line.label}`}
              amount={money(line.amount)}
            />
          ))}
          {b.discounts.length > 1 && (
            <Line label="Discounts in all" amount={money(b.discountTotal)} strong />
          )}
        </div>
      )}

      {b.addOns.length > 0 && (
        <div className="py-1.5">
          {b.addOns.map((line, index) => (
            <Line
              key={line.sourceId ?? index}
              label={line.label}
              note={addOnNote(line)}
              amount={money(line.amount)}
            />
          ))}
          {b.addOns.length > 1 && (
            <Line label="Add-ons in all" amount={money(b.addOnTotal)} strong />
          )}
        </div>
      )}

      {b.serviceFees.length > 0 && (
        <div className="py-1.5">
          {b.serviceFees.map((line, index) => (
            <Line
              key={line.sourceId ?? index}
              label={line.label}
              note={addOnNote(line)}
              amount={money(line.amount)}
            />
          ))}
          {b.serviceFees.length > 1 && (
            <Line label="Fees in all" amount={money(b.serviceFeeTotal)} strong />
          )}
        </div>
      )}

      <div className="py-1.5">
        <Line
          label={`Tax (${formatPercent(b.tax.rate)})`}
          note={b.tax.inclusive ? 'Already included in the prices above' : undefined}
          amount={b.tax.inclusive ? `${money(b.tax.amount)} included` : money(b.tax.amount)}
        />
        <Line label="Rental charges" amount={money(b.chargesTotal)} strong />
        <Line
          label="Refundable deposit"
          note={
            hasDeposit
              ? 'Held by the business and returned after the rental, less any agreed deductions.'
              : undefined
          }
          amount={money(b.deposit)}
        />
      </div>

      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 pt-4">
        <dt className="text-base font-bold">{totalLabel}</dt>
        <dd className="text-2xl font-bold tracking-tight tabular-nums text-primary">
          {money(b.totalPayable)}
        </dd>
      </div>
    </dl>
  );
}
