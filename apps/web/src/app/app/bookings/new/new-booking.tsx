'use client';

import { ApiError } from '@rentflow/sdk';
import {
  BOOKING_CHANNEL_LABELS,
  BookingErrorCodes,
  PricingErrorCodes,
  type BookingDetail,
  type CustomerInfo,
} from '@rentflow/types';
import {
  Alert,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Checkbox,
  EmptyState,
  Field,
  Input,
  RadioGroup,
  Select,
  Textarea,
  cn,
  useToast,
} from '@rentflow/ui';
import { bookingCreateSchema, type BookingCreateBody, type QuoteBody } from '@rentflow/validation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { BookOpenCheck, CalendarClock, Package, SlidersHorizontal, UserRound } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { CustomerPicker } from '@/components/bookings/customer-picker';
import { formatPeriod } from '@/components/bookings/labels';
import { isDateKey, viewerTimezone } from '@/components/bookings/time';
import { useActiveBranches } from '@/components/inventory/use-active-branches';
import {
  apiFieldErrors,
  issueErrors,
  wholeNumber,
  type FieldErrors,
} from '@/components/pricing/form-issues';
import { SubmitButton } from '@/components/submit-button';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { errorMessage, hasErrorCode } from '@/lib/errors';
import { localInputToIso, toLocalInputValue } from '@/lib/format';
import { useActiveProductOptions, useCustomer } from '@/lib/queries';
import { queryKeys } from '@/lib/query-keys';
import { parseId } from '@/lib/url-state';
import {
  addOnsOf,
  emptyItem,
  periodOf,
  quantityOf,
  type BookingDraft,
  type ItemDraft,
} from './draft';
import { ItemRow } from './item-row';
import { PricePanel } from './price-panel';
import { ProductAdder } from './product-adder';
import { StepHeader } from './step-header';

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_ITEMS = 20;
const CHANNELS = ['STAFF', 'WALK_IN'] as const;

interface Failure {
  title: string;
  messages: readonly string[];
  kind: 'rules' | 'limit' | 'other';
}

function instant(value: string | null): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** The form as it opens: tomorrow at 09:00 for a day, unless the link says otherwise. */
function initialDraft(params: URLSearchParams): BookingDraft {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(9, 0, 0, 0);
  const start = instant(params.get('startsAt')) ?? tomorrow;
  const givenEnd = instant(params.get('endsAt'));
  const end = givenEnd && givenEnd > start ? givenEnd : new Date(start.getTime() + DAY_MS);
  const unitId = parseId(params.get('unitId'));
  const productId = parseId(params.get('productId'));
  return {
    branchId: parseId(params.get('branchId')) ?? '',
    start: toLocalInputValue(start),
    end: toLocalInputValue(end),
    // A product named in the link starts the list; otherwise products are added from the search.
    items: productId
      ? [emptyItem(0, { productId, chooseUnits: Boolean(unitId), unitIds: unitId ? [unitId] : [] })]
      : [],
    discountCode: '',
    customerNote: '',
    channel: 'STAFF',
    repeatEvery: '',
    repeatCount: '2',
    status: 'PENDING',
    holdMinutes: '',
    overrideRules: false,
  };
}

/** The messages of one item row, keyed without the "items.N." prefix. */
function rowErrors(errors: FieldErrors, index: number): FieldErrors {
  const prefix = `items.${index}`;
  const found: Record<string, string> = {};
  for (const [path, message] of Object.entries(errors)) {
    if (path === prefix) found[''] = message;
    else if (path.startsWith(`${prefix}.`)) {
      const rest = path.slice(prefix.length + 1);
      found[rest] ??= message;
      // The API names an add-on by its place in the list; show it under the add-ons.
      if (rest.startsWith('addOns.')) found.addOns ??= message;
    }
  }
  return found;
}

function failureOf(error: unknown): Failure {
  const details = error instanceof ApiError ? error.details.map((detail) => detail.message) : [];
  if (hasErrorCode(error, BookingErrorCodes.RULES_BROKEN)) {
    return { kind: 'rules', title: 'This period breaks the rental rules', messages: details };
  }
  if (hasErrorCode(error, BookingErrorCodes.NOT_AVAILABLE)) {
    return { kind: 'other', title: 'Not available for this period', messages: [error.message] };
  }
  if (hasErrorCode(error, PricingErrorCodes.NO_RATE)) {
    return { kind: 'other', title: 'A product has no price yet', messages: [error.message] };
  }
  if (hasErrorCode(error, 'PLAN_LIMIT_REACHED')) {
    return { kind: 'limit', title: 'Your plan’s limit is reached', messages: [error.message] };
  }
  return {
    kind: 'other',
    title: 'The booking was not made',
    messages: details.length > 0 ? details : [errorMessage(error)],
  };
}

/** The staff booking form: who, where and when, what, and how it is booked. */
export function NewBooking() {
  const { can, session } = useAuth();
  const params = useSearchParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const formId = useId();
  const nextKey = useRef(1);
  const failureRef = useRef<HTMLDivElement>(null);

  const canBrowse = can('catalog.read');
  const canManage = can('bookings.manage');
  const canQuote = can('pricing.read');
  const { branches, ready } = useActiveBranches();
  const products = useActiveProductOptions({ enabled: canBrowse });
  const preselected = useCustomer(parseId(params.get('customerId')), {
    enabled: can('customers.read'),
  });

  const [draft, setDraft] = useState<BookingDraft>(() => initialDraft(params));
  // Undefined until a choice is made here, so a customer named in the link shows once loaded.
  const [picked, setPicked] = useState<CustomerInfo | null>();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<Failure | null>(null);
  const create = useMutation({
    mutationFn: (body: BookingCreateBody) => api.bookings.create(body),
  });

  useEffect(() => {
    if (failure) failureRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [failure]);

  const customer = picked === undefined ? (preselected.data ?? null) : picked;
  const branch =
    branches.find((option) => option.id === draft.branchId) ??
    branches.find((option) => option.isDefault) ??
    (branches.length === 1 ? branches[0] : undefined);
  const branchId = branch?.id ?? '';
  const branchTimezone = branch?.timezone ?? session?.tenant?.timezone;
  const period = periodOf(draft.start, draft.end);
  const repeatCount = draft.repeatEvery ? (wholeNumber(draft.repeatCount) ?? Number.NaN) : 1;
  const discountCode = draft.discountCode.trim();

  function change(patch: Partial<BookingDraft>) {
    setDraft((current) => ({ ...current, ...patch }));
    setErrors({});
    setFailure(null);
  }

  function changeItem(key: number, patch: Partial<ItemDraft>) {
    setDraft((current) => ({
      ...current,
      items: current.items.map((item) => (item.key === key ? { ...item, ...patch } : item)),
    }));
    setErrors({});
    setFailure(null);
  }

  const quoteRequests: (QuoteBody | null)[] = draft.items.map((item) => {
    const quantity = quantityOf(item);
    const addOns = addOnsOf(item);
    if (!item.productId || !branchId || !period || quantity === null) return null;
    if (addOns.some((addOn) => !(addOn.quantity >= 1 && addOn.quantity <= 1000))) return null;
    return {
      productId: item.productId,
      variantId: item.variantId || null,
      branchId,
      start: period.startsAt,
      end: period.endsAt,
      quantity,
      addOns,
      discountCode: discountCode || null,
      customerTag: customer?.groupTag ?? null,
    };
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const found: Record<string, string> = {};
    if (!customer) found.customerId = 'Choose a customer';
    if (!branchId) found.branchId = 'Choose a branch';
    if (!draft.start) found.startsAt = 'Enter when the booking starts';
    if (!draft.end) found.endsAt = 'Enter when the booking ends';
    if (draft.items.length === 0) found.items = 'Add at least one product';
    draft.items.forEach((item, index) => {
      if (!item.productId) found[`items.${index}.productId`] = 'Choose a product';
      if (item.chooseUnits && item.unitIds.length === 0) {
        found[`items.${index}.unitIds`] =
          'Choose the units, or untick the box to have them chosen for you';
      }
      for (const addOn of addOnsOf(item)) {
        if (!(addOn.quantity >= 1 && addOn.quantity <= 1000)) {
          found[`items.${index}.addOn.${addOn.addOnId}`] = 'Enter how many, from 1 to 1000';
        }
      }
    });
    const parsed =
      Object.keys(found).length === 0
        ? bookingCreateSchema.safeParse({
            customerId: customer?.id,
            branchId,
            startsAt: localInputToIso(draft.start),
            endsAt: localInputToIso(draft.end),
            channel: draft.channel,
            status: canManage ? draft.status : 'PENDING',
            holdMinutes:
              draft.status === 'PENDING' || !canManage ? wholeNumber(draft.holdMinutes) : null,
            discountCode,
            customerNote: draft.customerNote,
            overrideRules: canManage && draft.overrideRules,
            items: draft.items.map((item) => ({
              productId: item.productId,
              variantId: item.variantId || null,
              quantity: wholeNumber(item.quantity) ?? Number.NaN,
              unitIds: item.chooseUnits ? [...item.unitIds] : [],
              addOns: addOnsOf(item),
            })),
            repeat: draft.repeatEvery ? { every: draft.repeatEvery, count: repeatCount } : null,
          } satisfies Record<keyof BookingCreateBody, unknown>)
        : null;
    if (!parsed?.success) {
      setErrors(
        parsed
          ? issueErrors(parsed.error.issues, {
              formatLimit: (path, limit) =>
                path === 'holdMinutes'
                  ? `${limit.toLocaleString()} minutes`
                  : limit.toLocaleString(),
            })
          : found,
      );
      setFailure({
        kind: 'other',
        title: 'Some entries need attention',
        messages: ['Check the fields marked above, then try again.'],
      });
      return;
    }
    setErrors({});
    setFailure(null);
    create.mutate(parsed.data, {
      onError: (error) => {
        setErrors(apiFieldErrors(error));
        setFailure(failureOf(error));
      },
      onSuccess: (booking) => onCreated(booking),
    });
  }

  function onCreated(booking: BookingDetail) {
    const made = booking.series.length + 1;
    toast({
      title: made > 1 ? `${made.toLocaleString()} bookings made` : 'Booking made',
      description:
        made > 1
          ? `${booking.reference} and ${(made - 1).toLocaleString()} more for ${booking.customer.displayName}`
          : `${booking.reference} for ${booking.customer.displayName}`,
    });
    queryClient.setQueryData(queryKeys.bookings.detail(booking.id), booking);
    void queryClient.invalidateQueries({ queryKey: queryKeys.bookings.all });
    // A discount code that was used counts towards its limit.
    if (booking.discountCode) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.pricing.discountCodes });
    }
    if (can('bookings.read')) {
      router.push(`/app/bookings/${booking.id}`);
      return;
    }
    // Without access to bookings there is no page to open; start a fresh form instead.
    nextKey.current = 1;
    setPicked(null);
    setDraft(initialDraft(new URLSearchParams()));
  }

  if (!canBrowse) {
    return (
      <Card>
        <EmptyState
          icon={<BookOpenCheck />}
          title="A booking starts from a product"
          description="Your role cannot see the catalogue, so there is no product to choose. Ask an owner or administrator for access to products."
        />
      </Card>
    );
  }

  const statusOptions = [
    {
      value: 'PENDING' as const,
      label: 'Hold for confirmation',
      description:
        'The units are set aside and the booking waits as pending until it is confirmed or rejected.',
    },
    {
      value: 'CONFIRMED' as const,
      label: 'Confirm now',
      description: 'The booking is confirmed straight away.',
    },
  ];
  const periodAtBranch =
    period && branchTimezone && branchTimezone !== viewerTimezone()
      ? `At the branch (${branchTimezone} time): ${formatPeriod(period.startsAt, period.endsAt, branchTimezone)}.`
      : undefined;
  const today = toLocalInputValue(new Date()).slice(0, 10);
  const slotDate = isDateKey(draft.start.slice(0, 10)) ? draft.start.slice(0, 10) : today;

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="flex min-w-0 flex-col gap-6">
        {/* Outside the form below: adding a customer is a form of its own. */}
        <Card className="rounded-2xl">
          <StepHeader
            step={1}
            icon={UserRound}
            title="Customer"
            description="Who the booking is for."
            done={customer !== null}
          />
          <CardContent>
            <CustomerPicker
              value={customer}
              error={errors.customerId}
              onChange={(next) => {
                setPicked(next);
                setErrors({});
                setFailure(null);
              }}
            />
          </CardContent>
        </Card>

        <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-6">
          <Card className="rounded-2xl">
            <StepHeader
              step={2}
              icon={CalendarClock}
              title="Where and when"
              description="One period for everything in the booking."
              done={Boolean(branchId && period)}
            />
            <CardContent className="flex flex-col gap-4">
              <Field
                label="Branch"
                hint={
                  !can('branches.read')
                    ? 'Your role cannot see branches, so there is none to choose. Ask an owner or administrator for access.'
                    : ready && branches.length === 0
                      ? 'No branch is available to you.'
                      : undefined
                }
                error={errors.branchId}
                className="sm:max-w-sm"
              >
                {(props) => (
                  <Select
                    key={branches.length}
                    {...props}
                    value={branchId}
                    onChange={(event) =>
                      // Units belong to a branch, so chosen ones no longer apply.
                      change({
                        branchId: event.target.value,
                        items: draft.items.map((item) => ({ ...item, unitIds: [] })),
                      })
                    }
                  >
                    {!branchId && <option value="">Choose…</option>}
                    {branches.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <div className="grid items-start gap-4 sm:grid-cols-2">
                <Field label="Starts" hint="In your own local time." error={errors.startsAt}>
                  {(props) => (
                    <Input
                      type="datetime-local"
                      {...props}
                      value={draft.start}
                      onChange={(event) => change({ start: event.target.value })}
                    />
                  )}
                </Field>
                <Field label="Ends" error={errors.endsAt}>
                  {(props) => (
                    <Input
                      type="datetime-local"
                      {...props}
                      value={draft.end}
                      onChange={(event) => change({ end: event.target.value })}
                    />
                  )}
                </Field>
              </div>
              {periodAtBranch && <p className="text-xs text-muted-foreground">{periodAtBranch}</p>}
            </CardContent>
          </Card>

          <Card className="rounded-2xl">
            <StepHeader
              step={3}
              icon={Package}
              title="Items"
              description="What is rented. Search for a product to add it, then set its quantity."
              done={draft.items.some((item) => item.productId)}
            />
            <CardContent className="flex flex-col gap-4">
              <ProductAdder
                products={products.data?.items ?? []}
                loading={products.isPending}
                added={new Set(draft.items.map((item) => item.productId))}
                full={draft.items.length >= MAX_ITEMS}
                error={errors.items}
                onAdd={(product) =>
                  change({
                    items: [
                      ...draft.items,
                      emptyItem(nextKey.current++, { productId: product.id }),
                    ],
                  })
                }
              />
              {products.isError && (
                <Alert variant="danger" title="We could not load the products">
                  {errorMessage(products.error)}
                </Alert>
              )}
              {(products.data?.pagination.totalPages ?? 1) > 1 && (
                <p className="text-xs text-muted-foreground">
                  The first 100 active products by name are listed.
                </p>
              )}
              {draft.items.length === 0 && (
                <div className="flex flex-col items-center gap-1 rounded-xl border border-dashed border-border px-4 py-8 text-center">
                  <Package aria-hidden="true" className="size-6 text-muted-foreground" />
                  <p className="text-sm font-medium">No products yet</p>
                  <p className="text-xs text-muted-foreground">
                    Search above and pick a product to add it to the booking.
                  </p>
                </div>
              )}
              {draft.items.map((item, index) => (
                <ItemRow
                  key={item.key}
                  index={index}
                  item={item}
                  products={products.data?.items ?? []}
                  branchId={branchId}
                  period={period}
                  slotDate={slotDate}
                  errors={rowErrors(errors, index)}
                  onChange={(patch) => changeItem(item.key, patch)}
                  onRemove={() =>
                    change({ items: draft.items.filter((other) => other.key !== item.key) })
                  }
                  onPickPeriod={(startsAt, endsAt) =>
                    change({
                      start: toLocalInputValue(new Date(startsAt)),
                      end: toLocalInputValue(new Date(endsAt)),
                    })
                  }
                />
              ))}
            </CardContent>
          </Card>

          <Card className="rounded-2xl">
            <StepHeader
              step={4}
              icon={SlidersHorizontal}
              title="Options"
              description="A discount, a note, repeats, and how the booking is held."
            />
            <CardContent className="flex flex-col gap-4">
              <Field
                label="Discount code (optional)"
                error={errors.discountCode}
                className="sm:max-w-xs"
              >
                {(props) => (
                  <Input
                    autoComplete="off"
                    autoCapitalize="characters"
                    maxLength={32}
                    className="uppercase"
                    {...props}
                    value={draft.discountCode}
                    onChange={(event) => change({ discountCode: event.target.value })}
                  />
                )}
              </Field>
              <Field
                label="Note for the customer (optional)"
                hint="Shown to the customer with the booking. Internal notes can be added afterwards."
                error={errors.customerNote}
              >
                {(props) => (
                  <Textarea
                    rows={3}
                    maxLength={1000}
                    {...props}
                    value={draft.customerNote}
                    onChange={(event) => change({ customerNote: event.target.value })}
                  />
                )}
              </Field>
            </CardContent>
            <CardContent className="flex flex-col gap-4 border-t border-border pt-5">
              <div className="flex flex-col gap-0.5">
                <h3 className="text-sm font-semibold">Repeat</h3>
                <p className="text-sm text-muted-foreground">
                  Makes the same booking again at the same times. All or nothing: if any one of them
                  cannot be booked, none are made.
                </p>
              </div>
              <div className="grid items-start gap-4 sm:grid-cols-[minmax(0,16rem)_minmax(0,12rem)]">
                <Field label="Repeats" error={errors['repeat.every'] ?? errors.repeat}>
                  {(props) => (
                    <Select
                      {...props}
                      value={draft.repeatEvery}
                      onChange={(event) =>
                        change({ repeatEvery: event.target.value as BookingDraft['repeatEvery'] })
                      }
                    >
                      <option value="">Does not repeat</option>
                      <option value="DAY">Every day</option>
                      <option value="WEEK">Every week</option>
                    </Select>
                  )}
                </Field>
                {draft.repeatEvery && (
                  <Field
                    label="Bookings in all"
                    hint="From 2 to 52, counting the first."
                    error={errors['repeat.count']}
                  >
                    {(props) => (
                      <Input
                        type="number"
                        min={2}
                        max={52}
                        step={1}
                        className="tabular-nums"
                        {...props}
                        value={draft.repeatCount}
                        onChange={(event) => change({ repeatCount: event.target.value })}
                      />
                    )}
                  </Field>
                )}
              </div>
            </CardContent>
            <CardContent className="flex flex-col gap-4 border-t border-border pt-5">
              <h3 className="text-sm font-semibold">How to book</h3>
              {/* What the booking is and how long it waits on the left; its status on the right. */}
              <div className="grid items-start gap-x-8 gap-y-4 md:grid-cols-2">
                <div className="flex min-w-0 flex-col gap-4">
                  <Field label="Where the booking came from" error={errors.channel}>
                    {(props) => (
                      <Select
                        {...props}
                        value={draft.channel}
                        onChange={(event) =>
                          change({ channel: event.target.value as BookingDraft['channel'] })
                        }
                      >
                        {CHANNELS.map((channel) => (
                          <option key={channel} value={channel}>
                            {channel === 'STAFF'
                              ? 'Taken by staff (phone or message)'
                              : BOOKING_CHANNEL_LABELS[channel]}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                  {(draft.status === 'PENDING' || !canManage) && (
                    <Field
                      label="Hold for (minutes, optional)"
                      hint="After this long without a decision the booking expires and its units are freed. Leave empty to hold until someone decides."
                      error={errors.holdMinutes}
                    >
                      {(props) => (
                        <Input
                          type="number"
                          min={5}
                          max={43200}
                          step={1}
                          className="tabular-nums"
                          {...props}
                          value={draft.holdMinutes}
                          onChange={(event) => change({ holdMinutes: event.target.value })}
                        />
                      )}
                    </Field>
                  )}
                </div>
                <div className="flex min-w-0 flex-col gap-4">
                  {canManage ? (
                    <RadioGroup
                      legend="Booking status"
                      showLegend
                      options={statusOptions}
                      value={draft.status}
                      onChange={(status) => change({ status })}
                    />
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      The booking is held as pending until someone who can manage bookings confirms
                      it. Your role cannot confirm bookings.
                    </p>
                  )}
                  {canManage && (
                    <div className="flex items-start gap-3">
                      <Checkbox
                        id={`${formId}-override`}
                        className="mt-0.5"
                        checked={draft.overrideRules}
                        aria-describedby={`${formId}-override-hint`}
                        onChange={(event) => change({ overrideRules: event.target.checked })}
                      />
                      <div className="flex flex-col gap-0.5 text-sm">
                        <label htmlFor={`${formId}-override`} className="font-medium">
                          Book outside the rental rules
                        </label>
                        <span id={`${formId}-override-hint`} className="text-muted-foreground">
                          Allows a period the rental rules would refuse, such as one that is too
                          short, too soon, or outside opening times. Units must still be free.
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>
        </form>
      </div>

      <aside className="lg:sticky lg:top-20">
        <Card className="overflow-hidden rounded-2xl">
          <CardHeader className="border-b border-border bg-muted/40">
            <CardTitle>Summary</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 pt-5">
            <dl className="flex flex-col gap-2.5 text-sm">
              {(
                [
                  ['Customer', customer?.displayName],
                  ['Branch', branch?.name],
                  [
                    'When',
                    period ? formatPeriod(period.startsAt, period.endsAt, viewerTimezone()) : null,
                  ],
                ] as const
              ).map(([label, shown]) => (
                <div key={label} className="flex items-baseline justify-between gap-4">
                  <dt className="shrink-0 text-muted-foreground">{label}</dt>
                  <dd
                    className={cn(
                      'min-w-0 text-right font-medium',
                      !shown && 'font-normal text-muted-foreground',
                    )}
                  >
                    {shown || 'Not chosen yet'}
                  </dd>
                </div>
              ))}
            </dl>
            <div className="border-t border-border" />
            {canQuote ? (
              <PricePanel
                requests={quoteRequests}
                bookings={Number.isNaN(repeatCount) ? 1 : repeatCount}
                canSeeProducts={canBrowse}
              />
            ) : (
              <p className="text-sm text-muted-foreground">
                Your role cannot see prices. The booking is priced when it is made, and the price is
                shown on the booking.
              </p>
            )}
            <div ref={failureRef}>
              {failure && (
                <Alert variant="danger" title={failure.title}>
                  {failure.messages.length === 1 ? (
                    <p>{failure.messages[0]}</p>
                  ) : (
                    <ul className="list-disc pl-5">
                      {failure.messages.map((message) => (
                        <li key={message}>{message}</li>
                      ))}
                    </ul>
                  )}
                  {failure.kind === 'rules' && (
                    <p className="mt-2">
                      {canManage
                        ? 'To book anyway, tick “Book outside the rental rules” under How to book.'
                        : 'Someone who can manage bookings can book outside the rules.'}
                    </p>
                  )}
                  {failure.kind === 'limit' && can('billing.read') && (
                    <p className="mt-2">
                      <TextLink href="/app/billing">See your plan</TextLink>
                    </p>
                  )}
                </Alert>
              )}
            </div>
            <SubmitButton form={formId} pending={create.isPending} className="w-full">
              {draft.repeatEvery
                ? 'Make the bookings'
                : draft.status === 'CONFIRMED' && canManage
                  ? 'Book and confirm'
                  : 'Hold the booking'}
            </SubmitButton>
          </CardContent>
        </Card>
      </aside>
    </div>
  );
}
