import type { QuoteAddOnLine, QuoteInfo } from '@rentflow/types';
import { Alert } from '@rentflow/ui';
import type { ReactNode } from 'react';
import { formatDateTime, formatMoney, formatPercent } from '@/lib/format';
import { formatDuration, formatSignedPercent, formatUnits } from './labels';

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
      className={`flex items-baseline justify-between gap-4 py-2 text-sm ${strong ? 'font-semibold' : ''}`}
    >
      <dt className="min-w-0">
        {label}
        {note && <span className="block text-xs font-normal text-muted-foreground">{note}</span>}
      </dt>
      <dd className="shrink-0 whitespace-nowrap text-right tabular-nums">{amount}</dd>
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="py-2">
      <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{title}</h3>
      {children}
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

/** Every part of a quoted price, in the order it is worked out. */
export function QuoteResult({
  quote,
  booked = false,
}: {
  quote: QuoteInfo;
  /** The quote is the stored price of a booking that exists, not a preview. */
  booked?: boolean;
}) {
  const { breakdown: b, timezone } = quote;
  const money = (amount: string) => formatMoney(amount, b.currency);
  const item = quote.variant ? `${quote.product.name} (${quote.variant.name})` : quote.product.name;

  return (
    <section aria-label="Quote" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-semibold leading-tight">
          {b.quantity > 1 ? `${b.quantity.toLocaleString()} × ${item}` : item}
        </h2>
        <p className="text-sm text-muted-foreground">
          {quote.branch.name} · {formatDateTime(quote.start, timezone)} to{' '}
          {formatDateTime(quote.end, timezone)} ({formatDuration(b.duration.minutes)})
        </p>
        <p className="text-xs text-muted-foreground">Times are shown in {timezone} time.</p>
      </div>

      {quote.issues.length > 0 && (
        <Alert
          variant="warning"
          title={booked ? 'Booked outside the rental rules:' : 'This period cannot be booked:'}
        >
          <ul className="list-disc pl-5">
            {quote.issues.map((issue) => (
              <li key={`${issue.code}-${issue.message}`}>{issue.message}</li>
            ))}
          </ul>
          {!booked && <p className="mt-1">The price below is what it would cost if it could.</p>}
        </Alert>
      )}
      {quote.discountCodeMessage && (
        <Alert variant="info" title="The discount code was not applied">
          {quote.discountCodeMessage}
        </Alert>
      )}

      <dl className="divide-y divide-border rounded-md border border-border px-4">
        <Group title="Rental">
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
          <Line label="Base amount" amount={money(b.baseAmount)} strong />
        </Group>

        {b.adjustments.length > 0 && (
          <Group title="Price rules">
            {b.adjustments.map((line, index) => (
              <Line
                key={line.sourceId ?? index}
                label={`${line.label} (${formatSignedPercent(line.percent)})`}
                note={`On ${formatDuration(line.minutes)} of the rental`}
                amount={money(line.amount)}
              />
            ))}
          </Group>
        )}
        <Line label="Subtotal" amount={money(b.subtotal)} strong />

        {b.discounts.length > 0 && (
          <Group title="Discounts">
            {b.discounts.map((line, index) => (
              <Line key={line.sourceId ?? index} label={line.label} amount={money(line.amount)} />
            ))}
            {b.discounts.length > 1 && (
              <Line label="Discounts in all" amount={money(b.discountTotal)} strong />
            )}
          </Group>
        )}
        {b.addOns.length > 0 && (
          <Group title="Add-ons">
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
          </Group>
        )}
        {b.serviceFees.length > 0 && (
          <Group title="Fees">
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
          </Group>
        )}

        <Line
          label={`Tax (${formatPercent(b.tax.rate)})`}
          note={
            b.tax.inclusive
              ? `Already included in the prices above, on ${money(b.tax.taxableAmount)}`
              : `Added on ${money(b.tax.taxableAmount)}`
          }
          amount={b.tax.inclusive ? `${money(b.tax.amount)} included` : money(b.tax.amount)}
        />
        <Line label="Rental charges" amount={money(b.chargesTotal)} strong />
        <Line
          label="Refundable deposit"
          note="Held and returned after the rental. Not part of the charges or the tax."
          amount={money(b.deposit)}
        />
        <div className="flex items-baseline justify-between gap-4 py-3">
          <dt className="text-base font-semibold">Total to pay</dt>
          <dd className="text-xl font-semibold tabular-nums">{money(b.totalPayable)}</dd>
        </div>
      </dl>

      <p className="text-sm text-muted-foreground">
        Blocks the calendar from {formatDateTime(quote.blockedFrom, timezone)} to{' '}
        {formatDateTime(quote.blockedUntil, timezone)}, including time for preparation, cleaning,
        and late returns.
      </p>
    </section>
  );
}
