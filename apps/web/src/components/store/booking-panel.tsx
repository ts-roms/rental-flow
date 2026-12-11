'use client';

import type {
  StoreAddOn,
  StoreAvailability,
  StoreProductDetail,
  StoreQuote,
} from '@rentflow/types';
import { RATE_UNIT_LABELS } from '@rentflow/types';
import { Alert, Button, Card, Checkbox, Field, Input, Select, Skeleton } from '@rentflow/ui';
import { CircleAlert, CircleCheck, MapPin } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { formatPeriod, TimezoneNote } from '@/components/bookings/labels';
import {
  addDays,
  dateKeyOf,
  formatLongDate,
  weekdayOf,
  zonedInstant,
} from '@/components/bookings/time';
import { addOnPrice } from '@/components/pricing/labels';
import { toZonedInputValue, zonedInputToIso } from '@/components/rentals/time';
import { errorMessage } from '@/lib/errors';
import { formatMoney } from '@/lib/format';
import { openingMinute, parseSelection, selectionQuery } from '@/lib/store';
import { AvailabilityCalendar } from './availability-calendar';
import { PriceBreakdownList } from './price-breakdown';
import { SlotChoice, type SlotRange } from './slot-choice';
import { useStore } from './store-context';
import {
  useStoreAvailability,
  useStoreQuote,
  type OfferRequest,
  type OfferState,
} from './use-offer';

const MINUTE_MS = 60_000;
const pad = (value: number) => String(value).padStart(2, '0');

/** Chosen add-ons and how many of each, as typed. */
type ChosenAddOns = Readonly<Record<string, string>>;

interface Period {
  /** For courts and rooms: the day, "YYYY-MM-DD" at the branch, and the slots chosen on it. */
  date: string;
  slots: SlotRange | null;
  /** For everything else: `datetime-local` values, read as time at the branch. */
  start: string;
  end: string;
}

function shiftInput(value: string, minutes: number, timezone: string): string {
  const iso = zonedInputToIso(value, timezone);
  if (!iso) return '';
  return toZonedInputValue(new Date(Date.parse(iso) + minutes * MINUTE_MS).toISOString(), timezone);
}

/** One line saying whether the request can be booked, or why not. */
function AvailabilityLine({ state }: { state: OfferState<StoreAvailability> }) {
  const { data, checking, error } = state;
  if (error) {
    return (
      <p
        role="alert"
        className="flex items-start gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive"
      >
        <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        {errorMessage(error, 'We could not check availability.')}
      </p>
    );
  }
  if (!data) {
    return checking ? (
      <p role="status" className="text-sm text-muted-foreground">
        Checking availability…
      </p>
    ) : null;
  }
  if (data.canBook) {
    return (
      <p
        role="status"
        className="flex items-center gap-2 rounded-lg bg-success/10 px-3 py-2 text-sm font-medium text-success"
      >
        <CircleCheck aria-hidden="true" className="size-4 shrink-0" />
        Available for this time.
      </p>
    );
  }
  return (
    <div
      role="status"
      className="flex flex-col gap-1 rounded-lg bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive"
    >
      <p className="flex items-center gap-2">
        <CircleAlert aria-hidden="true" className="size-4 shrink-0" />
        Not available for this time.
      </p>
      {data.reasons.length > 0 ? (
        <ul className="list-disc pl-5 font-normal">
          {data.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      ) : (
        data.requested > data.available && (
          <p className="font-normal">
            {data.available === 0
              ? 'Nothing is free.'
              : `Only ${data.available.toLocaleString()} free, ${data.requested.toLocaleString()} asked for.`}
          </p>
        )
      )}
    </div>
  );
}

/** The price of the request, with anything that stands in the way of booking it. */
export function QuotePanel({ state }: { state: OfferState<StoreQuote> }) {
  const { data, checking, error } = state;
  if (error) {
    return (
      <Alert variant="danger" title="We could not work out the price">
        {errorMessage(error)}
      </Alert>
    );
  }
  if (!data) {
    return checking ? (
      <div role="status" aria-label="Working out the price" className="flex flex-col gap-2">
        <Skeleton className="h-5 w-full" />
        <Skeleton className="h-5 w-full" />
        <Skeleton className="h-7 w-2/3" />
      </div>
    ) : null;
  }
  return (
    <div className="flex flex-col gap-3">
      {data.issues.length > 0 && (
        <Alert variant="warning" title="This time cannot be booked:">
          <ul className="list-disc pl-5">
            {data.issues.map((issue) => (
              <li key={`${issue.code}-${issue.message}`}>{issue.message}</li>
            ))}
          </ul>
        </Alert>
      )}
      {data.discountCodeMessage && (
        <Alert variant="info" title="The discount code was not applied">
          {data.discountCodeMessage}
        </Alert>
      )}
      <PriceBreakdownList breakdown={data.breakdown} />
    </div>
  );
}

function AddOnPicker({
  addOns,
  currency,
  chosen,
  errors,
  onChange,
}: {
  addOns: readonly StoreAddOn[];
  currency: string;
  chosen: ChosenAddOns;
  errors: Readonly<Record<string, string>>;
  onChange: (next: ChosenAddOns) => void;
}) {
  const baseId = useId();
  const optional = addOns.filter((addOn) => !addOn.mandatory);
  const fees = addOns.filter((addOn) => addOn.mandatory);
  if (addOns.length === 0) return null;
  return (
    <fieldset className="flex min-w-0 flex-col gap-3">
      <legend className="mb-2 text-sm font-semibold">Extras</legend>
      {optional.map((addOn) => {
        const id = `${baseId}-${addOn.id}`;
        const quantity = chosen[addOn.id];
        const picked = quantity !== undefined;
        const error = errors[addOn.id];
        return (
          <div key={addOn.id} className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <Checkbox
              id={id}
              checked={picked}
              onChange={(event) => {
                const { [addOn.id]: _removed, ...rest } = chosen;
                onChange(event.target.checked ? { ...rest, [addOn.id]: '1' } : rest);
              }}
            />
            <label htmlFor={id} className="min-w-0 flex-1 text-sm">
              <span className="font-medium">{addOn.name}</span>{' '}
              <span className="text-muted-foreground">· {addOnPrice(addOn, currency)}</span>
            </label>
            {picked && addOn.pricingType !== 'PERCENT' && (
              <Input
                type="number"
                inputMode="numeric"
                min={1}
                max={100}
                step={1}
                aria-label={`${addOn.name}: how many`}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? `${id}-error` : undefined}
                className="w-20 tabular-nums"
                value={quantity}
                onChange={(event) => onChange({ ...chosen, [addOn.id]: event.target.value })}
              />
            )}
            {error && (
              <p id={`${id}-error`} className="w-full text-xs font-medium text-destructive">
                {error}
              </p>
            )}
          </div>
        );
      })}
      {fees.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Always charged:{' '}
          {fees.map((fee) => `${fee.name} (${addOnPrice(fee, currency)})`).join(', ')}.
        </p>
      )}
    </fieldset>
  );
}

/** How to reach the business, shown where booking online is not possible. */
export function ContactInstead({ title }: { title: string }) {
  const { info } = useStore();
  return (
    <Alert variant="info" title={title}>
      <p>Contact {info.name} to book:</p>
      <ul className="mt-1 flex flex-col gap-0.5">
        {info.contactPhone && (
          <li>
            <a
              href={`tel:${info.contactPhone.replace(/[^\d+]/g, '')}`}
              className="font-medium underline underline-offset-4"
            >
              {info.contactPhone}
            </a>
          </li>
        )}
        {info.contactEmail && (
          <li className="break-all">
            <a
              href={`mailto:${info.contactEmail}`}
              className="font-medium underline underline-offset-4"
            >
              {info.contactEmail}
            </a>
          </li>
        )}
        {!info.contactPhone && !info.contactEmail && (
          <li>Visit one of the locations listed on the home page.</li>
        )}
      </ul>
    </Alert>
  );
}

/** The frame of the panel: its heading, the price to expect, and the choices under it. */
function PanelCard({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card className="rounded-2xl shadow-raised">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-border px-5 py-4 sm:px-6">
        <h2 className="text-lg font-bold tracking-tight">{title}</h2>
        {aside}
      </div>
      <div className="flex flex-col gap-5 p-5 sm:p-6">{children}</div>
    </Card>
  );
}

/**
 * Choosing what to book: where, which option, how many, and when. Shows live
 * availability and the full price, and hands the choice to checkout in the
 * address. Nothing is reserved until the booking is sent at checkout.
 */
export function BookingPanel({ product }: { product: StoreProductDetail }) {
  const { slug, info, href } = useStore();
  const params = useSearchParams();
  // A choice carried in the address (back from checkout, or a shared link) is restored once.
  const [initial] = useState(() => {
    const selection = parseSelection(params);
    return selection?.productSlug === product.slug ? selection : null;
  });

  const isResource = product.inventoryModel === 'RESOURCE';
  const hasQuantity = product.inventoryModel === 'QUANTITY';
  const unit = product.fromPrice?.unit;
  const defaultMinutes = Math.max(
    product.rules.minDurationMinutes ?? 0,
    unit === 'HALF_HOUR' || unit === 'HOUR' ? 60 : 1440,
  );

  const [branchId, setBranchId] = useState(
    () =>
      product.branches.find((branch) => branch.id === initial?.branchId)?.id ??
      product.branches[0]?.id ??
      '',
  );
  const branch = product.branches.find((item) => item.id === branchId);
  const timezone = branch?.timezone ?? info.timezone;

  const [variantId, setVariantId] = useState(
    () =>
      product.variants.find((variant) => variant.id === initial?.variantId)?.id ??
      (product.variants.length === 1 ? (product.variants[0]?.id ?? '') : ''),
  );
  const [quantity, setQuantity] = useState(String(initial?.quantity ?? 1));
  const [period, setPeriod] = useState<Period>(() => {
    if (initial) {
      return {
        date: dateKeyOf(new Date(initial.startsAt), timezone),
        slots: isResource ? { startsAt: initial.startsAt, endsAt: initial.endsAt } : null,
        start: toZonedInputValue(initial.startsAt, timezone),
        end: toZonedInputValue(initial.endsAt, timezone),
      };
    }
    const today = dateKeyOf(new Date(), timezone);
    const tomorrow = addDays(today, 1);
    const opens = openingMinute(info.businessHours, weekdayOf(tomorrow)) ?? 9 * 60;
    const start = `${tomorrow}T${pad(Math.floor(opens / 60))}:${pad(opens % 60)}`;
    const end = toZonedInputValue(
      new Date(zonedInstant(tomorrow, opens + defaultMinutes, timezone)).toISOString(),
      timezone,
    );
    return { date: today, slots: null, start, end };
  });
  const [chosen, setChosen] = useState<ChosenAddOns>(() =>
    Object.fromEntries(
      (initial?.addOns ?? [])
        .filter((choice) =>
          product.addOns.some((addOn) => addOn.id === choice.addOnId && !addOn.mandatory),
        )
        .map((choice) => [choice.addOnId, String(choice.quantity)]),
    ),
  );
  const [codeText, setCodeText] = useState(initial?.discountCode ?? '');
  const [code, setCode] = useState(initial?.discountCode ?? null);

  // --- What the choices add up to ---------------------------------------------------
  const startsAt = isResource
    ? (period.slots?.startsAt ?? null)
    : zonedInputToIso(period.start, timezone);
  const endsAt = isResource
    ? (period.slots?.endsAt ?? null)
    : zonedInputToIso(period.end, timezone);
  const endBeforeStart =
    startsAt !== null && endsAt !== null && Date.parse(endsAt) <= Date.parse(startsAt);
  const hasPeriod = startsAt !== null && endsAt !== null && !endBeforeStart;

  const count = hasQuantity ? Number(quantity) : 1;
  const quantityError =
    Number.isInteger(count) && count >= 1 && count <= 1000
      ? undefined
      : 'Enter a whole number from 1 to 1,000';

  const addOnErrors: Record<string, string> = {};
  const addOns: OfferRequest['addOns'] = [];
  for (const [addOnId, typed] of Object.entries(chosen)) {
    const amount = Number(typed);
    if (Number.isInteger(amount) && amount >= 1 && amount <= 100) {
      addOns.push({ addOnId, quantity: amount });
    } else addOnErrors[addOnId] = 'Enter a whole number from 1 to 100';
  }

  const needsVariant = product.variants.length > 0 && !variantId;
  const complete =
    Boolean(branchId) &&
    !needsVariant &&
    hasPeriod &&
    !quantityError &&
    Object.keys(addOnErrors).length === 0;
  const request: OfferRequest | null =
    complete && startsAt && endsAt
      ? {
          productId: product.id,
          variantId: variantId || null,
          branchId,
          startsAt,
          endsAt,
          quantity: count,
          addOns,
          discountCode: code,
        }
      : null;

  const availability = useStoreAvailability(slug, request);
  const quote = useStoreQuote(slug, request);
  const ready =
    request !== null &&
    availability.data?.canBook === true &&
    quote.data !== undefined &&
    quote.data.issues.length === 0;
  const waiting = request !== null && (availability.checking || quote.checking);

  const selectedDays = isResource
    ? { from: period.date, to: period.date }
    : hasPeriod && startsAt && endsAt
      ? {
          from: dateKeyOf(new Date(startsAt), timezone),
          to: dateKeyOf(new Date(Date.parse(endsAt) - 1), timezone),
        }
      : null;

  function pickDay(dateKey: string) {
    if (isResource) {
      setPeriod((current) => ({ ...current, date: dateKey, slots: null }));
      return;
    }
    // The rental keeps its time of day and its length, and moves to the day picked.
    setPeriod((current) => {
      const from = zonedInputToIso(current.start, timezone);
      const to = zonedInputToIso(current.end, timezone);
      const length =
        from && to && Date.parse(to) > Date.parse(from)
          ? (Date.parse(to) - Date.parse(from)) / MINUTE_MS
          : defaultMinutes;
      const start = `${dateKey}T${current.start.slice(11, 16) || '09:00'}`;
      return { ...current, start, end: shiftInput(start, length, timezone) || current.end };
    });
  }

  function applyCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = codeText.trim().toUpperCase();
    setCodeText(next);
    setCode(next || null);
  }

  const missing = needsVariant
    ? 'Choose an option to see the price.'
    : !hasPeriod
      ? isResource
        ? 'Choose a day and at least one slot to see the price.'
        : 'Choose when the rental starts and ends to see the price.'
      : null;

  if (product.branches.length === 0 || !product.fromPrice) {
    return (
      <PanelCard title="Booking">
        <ContactInstead
          title={
            product.fromPrice
              ? 'This product is not available at any branch right now.'
              : 'This product has no price online.'
          }
        />
      </PanelCard>
    );
  }

  return (
    <PanelCard
      title={info.onlineBooking ? 'Book this' : 'Availability and price'}
      aside={
        <p className="text-sm text-muted-foreground">
          From{' '}
          <span className="font-semibold text-foreground tabular-nums">
            {formatMoney(product.fromPrice.amount, info.currency)}
          </span>{' '}
          per {RATE_UNIT_LABELS[product.fromPrice.unit]}
        </p>
      }
    >
      <>
        {product.branches.length > 1 ? (
          <Field label="Branch">
            {(control) => (
              <Select
                {...control}
                value={branchId}
                onChange={(event) => {
                  setBranchId(event.target.value);
                  setPeriod((current) => ({ ...current, slots: null }));
                }}
              >
                {product.branches.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        ) : (
          branch && (
            <p className="flex items-center gap-2 text-sm">
              <MapPin aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              <span>
                <span className="text-muted-foreground">At </span>
                <span className="font-medium">{branch.name}</span>
              </span>
            </p>
          )
        )}

        {product.variants.length > 0 && (
          <Field label="Option">
            {(control) => (
              <Select
                {...control}
                value={variantId}
                onChange={(event) => setVariantId(event.target.value)}
              >
                {product.variants.length > 1 && <option value="">Choose an option</option>}
                {product.variants.map((variant) => (
                  <option key={variant.id} value={variant.id}>
                    {variant.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}

        {hasQuantity && (
          <Field label="How many" error={quantityError} className="max-w-32">
            {(control) => (
              <Input
                {...control}
                type="number"
                inputMode="numeric"
                min={1}
                max={1000}
                step={1}
                className="tabular-nums"
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
              />
            )}
          </Field>
        )}

        <div className="flex flex-col gap-2">
          <p className="text-sm font-semibold">
            {isResource ? 'Choose a day' : 'Availability. Choose a day to start on'}
          </p>
          <AvailabilityCalendar
            // A different product, option, or branch has a different calendar.
            key={`${branchId}|${variantId}`}
            slug={slug}
            productId={product.id}
            variantId={variantId || null}
            branchId={branchId}
            timezone={timezone}
            selected={selectedDays}
            onPick={pickDay}
          />
        </div>

        {isResource ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm font-semibold">Slots on {formatLongDate(period.date)}</p>
            <SlotChoice
              slug={slug}
              productId={product.id}
              branchId={branchId}
              date={period.date}
              value={period.slots}
              onChange={(slots) => setPeriod((current) => ({ ...current, slots }))}
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1">
            <Field label="Starts">
              {(control) => (
                <Input
                  {...control}
                  type="datetime-local"
                  value={period.start}
                  onChange={(event) =>
                    setPeriod((current) => ({ ...current, start: event.target.value }))
                  }
                />
              )}
            </Field>
            <Field
              label="Ends"
              error={endBeforeStart ? 'The end must be after the start' : undefined}
            >
              {(control) => (
                <Input
                  {...control}
                  type="datetime-local"
                  min={period.start || undefined}
                  value={period.end}
                  onChange={(event) =>
                    setPeriod((current) => ({ ...current, end: event.target.value }))
                  }
                />
              )}
            </Field>
          </div>
        )}
        <TimezoneNote timezone={timezone} />

        <AddOnPicker
          addOns={product.addOns}
          currency={info.currency}
          chosen={chosen}
          errors={addOnErrors}
          onChange={setChosen}
        />

        <form onSubmit={applyCode} className="flex items-end gap-2">
          <Field label="Discount code" className="min-w-0 flex-1">
            {(control) => (
              <Input
                {...control}
                value={codeText}
                maxLength={32}
                autoComplete="off"
                autoCapitalize="characters"
                onChange={(event) => setCodeText(event.target.value)}
              />
            )}
          </Field>
          <Button type="submit" variant="outline">
            Apply
          </Button>
        </form>

        <div className="flex flex-col gap-3 rounded-xl border border-border bg-muted/40 p-4">
          {hasPeriod && startsAt && endsAt && (
            <p className="text-sm font-semibold">{formatPeriod(startsAt, endsAt, timezone)}</p>
          )}
          {missing && <p className="text-sm text-muted-foreground">{missing}</p>}
          <AvailabilityLine state={availability} />
          <QuotePanel state={quote} />
        </div>

        {!info.onlineBooking ? (
          <ContactInstead title="This business does not take bookings online." />
        ) : ready && request ? (
          <div className="flex flex-col gap-2">
            <Button asChild size="lg" className="h-11 w-full text-base">
              <Link
                href={href(`/book?${selectionQuery({ ...request, productSlug: product.slug })}`)}
              >
                Book now
              </Link>
            </Button>
            <p className="text-center text-xs text-muted-foreground">
              Nothing is reserved yet. You confirm the booking on the next page.
            </p>
          </div>
        ) : (
          <Button size="lg" className="h-11 w-full text-base" disabled>
            {waiting ? 'Checking…' : 'Book now'}
          </Button>
        )}
      </>
    </PanelCard>
  );
}
