'use client';

import {
  DAMAGE_SEVERITY_LABELS,
  type DamageSeverity,
  type RentalDetail,
  type RentalItemInfo,
} from '@rentflow/types';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  ConfirmDialog,
  Field,
  Input,
  Select,
  Spinner,
  Textarea,
} from '@rentflow/ui';
import { checkInSchema, type CheckInBody } from '@rentflow/validation';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useId, useState, type FormEvent } from 'react';
import { viewerTimezone } from '@/components/bookings/time';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { PageHeader } from '@/components/page-header';
import {
  apiFieldErrors,
  issueErrors,
  wholeNumber,
  type FieldErrors,
} from '@/components/pricing/form-issues';
import {
  inspectionBody,
  InspectionFields,
  newInspectionDraft,
  type InspectionDraft,
} from '@/components/rentals/inspection-fields';
import { RentalStatusBadge } from '@/components/rentals/labels';
import { isZeroMoney, moneyOrNull } from '@/components/rentals/money';
import { formatLateness, toZonedInputValue, zonedInputToIso } from '@/components/rentals/time';
import { useRentalSaved } from '@/components/rentals/use-rental-saved';
import { RequirePermission } from '@/components/require-permission';
import { SubmitButton } from '@/components/submit-button';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';
import { formatDateTime, formatMoney } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';
import { useDebounced } from '@/lib/use-debounced';

const SEVERITIES: readonly DamageSeverity[] = ['MINOR', 'MODERATE', 'MAJOR', 'TOTAL_LOSS'];

const AFTER_RETURN = [
  { value: 'AVAILABLE', label: 'Ready to rent' },
  { value: 'MAINTENANCE', label: 'Needs maintenance' },
  { value: 'DAMAGED', label: 'Damaged' },
  { value: 'LOST', label: 'Lost' },
] as const;
type AfterReturn = (typeof AFTER_RETURN)[number]['value'];

interface DamageRow {
  /** Identifies the row while it is edited. Not sent. */
  key: number;
  severity: DamageSeverity;
  description: string;
  estimatedCost: string;
  chargeAmount: string;
}

interface ItemDraft {
  inspection: InspectionDraft;
  damaged: string;
  missing: string;
  missingCharge: string;
  assetStatus: AfterReturn;
  damages: DamageRow[];
}

let nextDamageKey = 1;

const draftFor = (): ItemDraft => ({
  inspection: newInspectionDraft(),
  damaged: '',
  missing: '',
  missingCharge: '',
  assetStatus: 'AVAILABLE',
  damages: [],
});

function DamagesEditor({
  item,
  draft,
  currency,
  disabled,
  error,
  onChange,
}: {
  item: RentalItemInfo;
  draft: ItemDraft;
  currency: string;
  disabled: boolean;
  error: (path: string) => string | undefined;
  onChange: (change: (draft: ItemDraft) => ItemDraft) => void;
}) {
  const setRow = (key: number, patch: Partial<DamageRow>) =>
    onChange((current) => ({
      ...current,
      damages: current.damages.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    }));

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium">Damage</legend>
      {draft.damages.length === 0 && (
        <p className="text-sm text-muted-foreground">No damage is recorded for {item.label}.</p>
      )}
      {draft.damages.map((row, index) => (
        <div key={row.key} className="flex flex-col gap-3 rounded-md border border-border p-3">
          <div className="grid items-start gap-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
            <Field label="Severity" error={error(`damages.${index}.severity`)}>
              {(props) => (
                <Select
                  disabled={disabled}
                  {...props}
                  value={row.severity}
                  onChange={(event) =>
                    setRow(row.key, { severity: event.target.value as DamageSeverity })
                  }
                >
                  {SEVERITIES.map((severity) => (
                    <option key={severity} value={severity}>
                      {DAMAGE_SEVERITY_LABELS[severity]}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="What is damaged" error={error(`damages.${index}.description`)}>
              {(props) => (
                <Textarea
                  rows={2}
                  maxLength={500}
                  disabled={disabled}
                  {...props}
                  value={row.description}
                  onChange={(event) => setRow(row.key, { description: event.target.value })}
                />
              )}
            </Field>
          </div>
          <div className="grid items-start gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
            <Field
              label={`Estimated cost (${currency}, optional)`}
              hint="What the repair or replacement is expected to cost you."
              error={error(`damages.${index}.estimatedCost`)}
            >
              {(props) => (
                <Input
                  inputMode="decimal"
                  maxLength={12}
                  autoComplete="off"
                  disabled={disabled}
                  {...props}
                  value={row.estimatedCost}
                  onChange={(event) => setRow(row.key, { estimatedCost: event.target.value })}
                />
              )}
            </Field>
            <Field
              label={`Charge the customer (${currency}, optional)`}
              hint="Leave empty to charge nothing now."
              error={error(`damages.${index}.chargeAmount`)}
            >
              {(props) => (
                <Input
                  inputMode="decimal"
                  maxLength={12}
                  autoComplete="off"
                  disabled={disabled}
                  {...props}
                  value={row.chargeAmount}
                  onChange={(event) => setRow(row.key, { chargeAmount: event.target.value })}
                />
              )}
            </Field>
            <Button
              variant="ghost"
              size="sm"
              className="text-destructive sm:mt-6"
              disabled={disabled}
              aria-label={`Remove damage ${index + 1} of ${item.label}`}
              onClick={() =>
                onChange((current) => ({
                  ...current,
                  damages: current.damages.filter((other) => other.key !== row.key),
                }))
              }
            >
              <Trash2 aria-hidden="true" />
              Remove
            </Button>
          </div>
        </div>
      ))}
      {error('damages') && (
        <p role="alert" className="text-xs font-medium text-destructive">
          {error('damages')}
        </p>
      )}
      <div>
        <Button
          variant="outline"
          size="sm"
          disabled={disabled || draft.damages.length >= 20}
          onClick={() =>
            onChange((current) => ({
              ...current,
              damages: [
                ...current.damages,
                {
                  key: nextDamageKey++,
                  severity: 'MINOR',
                  description: '',
                  estimatedCost: '',
                  chargeAmount: '',
                },
              ],
            }))
          }
        >
          <Plus aria-hidden="true" />
          Record damage
        </Button>
      </div>
    </fieldset>
  );
}

function ItemSection({
  rental,
  item,
  draft,
  disabled,
  error,
  onChange,
  onBusyChange,
}: {
  rental: RentalDetail;
  item: RentalItemInfo;
  draft: ItemDraft;
  disabled: boolean;
  error: (path: string) => string | undefined;
  onChange: (change: (draft: ItemDraft) => ItemDraft) => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const product = item.variant ? `${item.product.name} (${item.variant.name})` : item.product.name;
  const changeInspection = useCallback(
    (change: (inspection: InspectionDraft) => InspectionDraft) =>
      onChange((current) => ({ ...current, inspection: change(current.inspection) })),
    [onChange],
  );

  return (
    <li className="flex flex-col gap-4 py-5 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="font-medium">
          {item.quantity > 1 && `${item.quantity.toLocaleString()} × `}
          {item.label}
        </h3>
        {item.label !== product && <span className="text-sm text-muted-foreground">{product}</span>}
      </div>

      {item.kind === 'QUANTITY' && (
        <div className="grid items-start gap-4 sm:grid-cols-3">
          <Field
            label="Came back damaged"
            hint={`Of the ${item.quantity.toLocaleString()} that went out.`}
            error={error('quantityDamaged')}
          >
            {(props) => (
              <Input
                inputMode="numeric"
                maxLength={6}
                placeholder="0"
                autoComplete="off"
                disabled={disabled}
                {...props}
                value={draft.damaged}
                onChange={(event) =>
                  onChange((current) => ({ ...current, damaged: event.target.value }))
                }
              />
            )}
          </Field>
          <Field label="Did not come back" error={error('quantityMissing')}>
            {(props) => (
              <Input
                inputMode="numeric"
                maxLength={6}
                placeholder="0"
                autoComplete="off"
                disabled={disabled}
                {...props}
                value={draft.missing}
                onChange={(event) =>
                  onChange((current) => ({ ...current, missing: event.target.value }))
                }
              />
            )}
          </Field>
          <Field
            label={`Charge for what is missing (${rental.currency}, optional)`}
            hint="One amount for all of it."
            error={error('missingCharge')}
          >
            {(props) => (
              <Input
                inputMode="decimal"
                maxLength={12}
                autoComplete="off"
                disabled={disabled}
                {...props}
                value={draft.missingCharge}
                onChange={(event) =>
                  onChange((current) => ({ ...current, missingCharge: event.target.value }))
                }
              />
            )}
          </Field>
        </div>
      )}

      {item.kind === 'ASSET' && (
        <Field
          label="After the return"
          hint="Only a unit that is ready to rent can be booked again straight away."
          error={error('assetStatus')}
          className="sm:max-w-xs"
        >
          {(props) => (
            <Select
              disabled={disabled}
              {...props}
              value={draft.assetStatus}
              onChange={(event) =>
                onChange((current) => ({
                  ...current,
                  assetStatus: event.target.value as AfterReturn,
                }))
              }
            >
              {AFTER_RETURN.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
      )}

      <InspectionFields
        draft={draft.inspection}
        onChange={changeInspection}
        error={error}
        bookingId={rental.booking.id}
        subject={item.label}
        hasAsset={item.kind === 'ASSET'}
        disabled={disabled}
        onBusyChange={onBusyChange}
      />

      <DamagesEditor
        item={item}
        draft={draft}
        currency={rental.currency}
        disabled={disabled}
        error={error}
        onChange={onChange}
      />
    </li>
  );
}

function CheckInView({ rental }: { rental: RentalDetail }) {
  const { can } = useAuth();
  const router = useRouter();
  const saved = useRentalSaved();
  const baseId = useId();
  const tz = rental.timezone;
  const canManage = can('rentals.manage');
  const canTakeBack = rental.actions.includes('check_in');
  const money = (amount: string) => formatMoney(amount, rental.currency);
  const parents = [
    { href: '/app/rentals', label: 'Rentals' },
    { href: `/app/rentals/${rental.id}`, label: rental.booking.reference },
  ];

  const [drafts, setDrafts] = useState<Record<string, ItemDraft>>({});
  const [returnedAtText, setReturnedAtText] = useState('');
  const [waiveLateFee, setWaiveLateFee] = useState(false);
  const [waiveReason, setWaiveReason] = useState('');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [pendingBody, setPendingBody] = useState<CheckInBody | null>(null);

  // Only a person who manages rentals may say the units came back earlier than now.
  const returnedAt =
    canManage && returnedAtText ? (zonedInputToIso(returnedAtText, tz) ?? undefined) : undefined;
  const previewAt = useDebounced(returnedAt ?? '');
  const preview = useQuery({
    queryKey: queryKeys.rentals.returnPreview(rental.id, previewAt || undefined),
    queryFn: ({ signal }) =>
      api.rentals.returnPreview(rental.id, previewAt ? { returnedAt: previewAt } : {}, { signal }),
    enabled: canTakeBack,
    // "Now" moves on, and so does the fee for returning now.
    refetchInterval: previewAt ? false : 60_000,
  });

  const takeBack = useMutation({
    mutationFn: (body: CheckInBody) => api.rentals.checkIn(rental.id, body),
    onSuccess: (result) => {
      saved('Taken back', result, { units: true });
      router.push(`/app/rentals/${rental.id}`);
    },
    onError: (error) => {
      setPendingBody(null);
      setErrors(apiFieldErrors(error));
    },
  });

  const changeDraft = useCallback(
    (item: RentalItemInfo, change: (draft: ItemDraft) => ItemDraft) =>
      setDrafts((current) => ({ ...current, [item.id]: change(current[item.id] ?? draftFor()) })),
    [],
  );
  const changeBusy = useCallback(
    (itemId: string, value: boolean) =>
      setBusy((current) =>
        Boolean(current[itemId]) === value ? current : { ...current, [itemId]: value },
      ),
    [],
  );
  const uploading = Object.values(busy).some(Boolean);
  const pending = takeBack.isPending;

  function submit(event: FormEvent) {
    event.preventDefault();
    takeBack.reset();
    const found: Record<string, string> = {};

    if (canManage && returnedAtText) {
      if (!returnedAt) found.returnedAt = 'Enter a date and time';
      else if (new Date(returnedAt) > new Date()) {
        found.returnedAt = 'The return cannot be in the future';
      } else if (new Date(returnedAt) < new Date(rental.checkedOutAt)) {
        found.returnedAt = 'The return cannot be before the hand-over';
      }
    }

    const body: CheckInBody = {
      ...(returnedAt ? { returnedAt } : {}),
      notes,
      waiveLateFee: canManage && waiveLateFee,
      waiveReason: canManage && waiveLateFee ? waiveReason : '',
      items: rental.items.map((item, index) => {
        const draft = drafts[item.id] ?? draftFor();
        const counted = item.kind === 'QUANTITY';
        const damaged = counted ? (wholeNumber(draft.damaged) ?? 0) : 0;
        const missing = counted ? (wholeNumber(draft.missing) ?? 0) : 0;
        if (
          Number.isInteger(damaged) &&
          Number.isInteger(missing) &&
          damaged + missing > item.quantity
        ) {
          found[`items.${index}.quantityMissing`] =
            `Damaged and missing together cannot be more than the ${item.quantity.toLocaleString()} that went out`;
        }
        return {
          rentalItemId: item.id,
          ...inspectionBody(draft.inspection, item.kind === 'ASSET'),
          quantityDamaged: damaged,
          quantityMissing: missing,
          missingCharge: counted ? moneyOrNull(draft.missingCharge) : null,
          damages: draft.damages.map((row) => ({
            severity: row.severity,
            description: row.description,
            estimatedCost: moneyOrNull(row.estimatedCost),
            chargeAmount: moneyOrNull(row.chargeAmount),
          })),
          ...(item.kind === 'ASSET' ? { assetStatus: draft.assetStatus } : {}),
        };
      }),
    };

    const parsed = checkInSchema.safeParse(body);
    const issues = parsed.success ? {} : issueErrors(parsed.error.issues);
    const all = { ...issues, ...found };
    setErrors(all);
    if (Object.keys(all).length > 0) return;
    setPendingBody(body);
  }

  if (!canTakeBack) {
    return (
      <>
        <PageHeader
          parents={parents}
          title="Take back"
          badge={<RentalStatusBadge status={rental.status} overdue={rental.overdue} />}
        />
        <Alert
          variant="info"
          title={
            rental.status === 'RETURNED'
              ? 'This rental has already been taken back'
              : 'You cannot take this rental back'
          }
        >
          {rental.status !== 'RETURNED' && <p>Taking back needs a role that processes rentals.</p>}
          <TextLink href={`/app/rentals/${rental.id}`}>Back to the rental</TextLink>
        </Alert>
      </>
    );
  }

  const fee = preview.data;
  const late = fee !== undefined && fee.lateMinutes > 0;
  // Messages for fields that are not on screen, so nothing is refused without a word.
  const unplaced = Object.entries(errors).filter(
    ([path]) =>
      path === 'items' || (!canManage && (path === 'returnedAt' || path === 'waiveReason')),
  );

  return (
    <>
      <PageHeader
        parents={parents}
        title="Take back"
        description={`${rental.booking.reference} · ${rental.customer.displayName}`}
        badge={<RentalStatusBadge status={rental.status} overdue={rental.overdue} />}
      />

      <form onSubmit={submit} noValidate className="flex flex-col gap-6">
        <Card>
          <CardHeader>
            <CardTitle>What came back</CardTitle>
            <CardDescription>
              Go through every unit. Handed over {formatDateTime(rental.checkedOutAt, tz)}, due back{' '}
              {formatDateTime(rental.dueAt, tz)}.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col divide-y divide-border">
              {rental.items.map((item, index) => (
                <ItemSection
                  key={item.id}
                  rental={rental}
                  item={item}
                  draft={drafts[item.id] ?? draftFor()}
                  disabled={pending}
                  error={(path) => errors[`items.${index}.${path}`]}
                  onChange={(change) => changeDraft(item, change)}
                  onBusyChange={(value) => changeBusy(item.id, value)}
                />
              ))}
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Late fee</CardTitle>
            <CardDescription>
              Worked out from the time the units came back and the late fee terms of each product.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {canManage && (
              <Field
                label="Returned at (optional)"
                hint={`Leave empty for now. Fill in when the units came back earlier and are only being recorded now.${
                  tz === viewerTimezone() ? '' : ` In ${tz} time, the time at the branch.`
                }`}
                error={errors.returnedAt}
                className="sm:max-w-xs"
              >
                {(props) => (
                  <Input
                    type="datetime-local"
                    min={toZonedInputValue(rental.checkedOutAt, tz)}
                    max={toZonedInputValue(new Date().toISOString(), tz)}
                    disabled={pending}
                    {...props}
                    value={returnedAtText}
                    onChange={(event) => setReturnedAtText(event.target.value)}
                  />
                )}
              </Field>
            )}

            <div aria-live="polite" className="rounded-md border border-border p-3 text-sm">
              {fee ? (
                <div className={`flex flex-col gap-2 ${preview.isFetching ? 'opacity-60' : ''}`}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                    <span>
                      {late
                        ? `${formatLateness(fee.lateMinutes)} late, returning ${formatDateTime(fee.returnedAt, tz)}`
                        : `On time, returning ${formatDateTime(fee.returnedAt, tz)}`}
                    </span>
                    <span
                      className={`text-base font-semibold tabular-nums ${
                        waiveLateFee && canManage ? 'text-muted-foreground line-through' : ''
                      }`}
                    >
                      {formatMoney(fee.lateFee, fee.currency)}
                    </span>
                  </div>
                  {fee.lines.length > 0 && !isZeroMoney(fee.lateFee) && (
                    <ul className="flex flex-col gap-0.5 text-xs text-muted-foreground">
                      {fee.lines.map((line) => (
                        <li key={line.rentalItemId} className="flex justify-between gap-4">
                          <span className="break-words">{line.label}</span>
                          <span className="tabular-nums">
                            {formatMoney(line.amount, fee.currency)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {waiveLateFee && canManage && !isZeroMoney(fee.lateFee) && (
                    <p className="text-xs text-muted-foreground">
                      Waived: no late fee will be charged.
                    </p>
                  )}
                </div>
              ) : preview.isError ? (
                <div className="flex flex-wrap items-center gap-3 text-destructive">
                  <span>The late fee could not be worked out: {errorMessage(preview.error)}</span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void preview.refetch()}
                    disabled={preview.isFetching}
                  >
                    {preview.isFetching && <Spinner />}
                    Retry
                  </Button>
                </div>
              ) : (
                <span role="status" className="flex items-center gap-2 text-muted-foreground">
                  <Spinner />
                  Working out the late fee…
                </span>
              )}
            </div>

            {canManage && (
              <>
                <div className="flex items-start gap-3">
                  <Checkbox
                    id={`${baseId}-waive`}
                    className="mt-0.5"
                    checked={waiveLateFee}
                    disabled={pending}
                    onChange={(event) => setWaiveLateFee(event.target.checked)}
                  />
                  <label htmlFor={`${baseId}-waive`} className="text-sm">
                    <span className="font-medium">Waive the late fee</span>
                    <span className="block text-muted-foreground">
                      Charges nothing for the late return. A reason is kept with the rental.
                    </span>
                  </label>
                </div>
                {waiveLateFee && (
                  <Field label="Why the late fee is waived" error={errors.waiveReason}>
                    {(props) => (
                      <Textarea
                        rows={2}
                        maxLength={300}
                        disabled={pending}
                        {...props}
                        value={waiveReason}
                        onChange={(event) => setWaiveReason(event.target.value)}
                      />
                    )}
                  </Field>
                )}
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Finish</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <Field label="Notes on the return (optional)" error={errors.notes}>
              {(props) => (
                <Textarea
                  rows={3}
                  maxLength={1000}
                  disabled={pending}
                  {...props}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                />
              )}
            </Field>

            {takeBack.isError && (
              <Alert variant="danger" title="The rental was not taken back">
                {errorMessage(takeBack.error)}
              </Alert>
            )}
            {unplaced.length > 0 && (
              <Alert variant="danger">
                <ul className="list-disc pl-5">
                  {unplaced.map(([path, message]) => (
                    <li key={path}>{message}</li>
                  ))}
                </ul>
              </Alert>
            )}
            {Object.keys(errors).length > unplaced.length && (
              <p role="alert" className="text-sm font-medium text-destructive">
                Some entries need a look. They are marked above.
              </p>
            )}

            <div className="flex flex-wrap items-center justify-end gap-3">
              {uploading && (
                <span className="text-sm text-muted-foreground">
                  Waiting for photographs to finish uploading…
                </span>
              )}
              <Button asChild variant="outline">
                <Link href={`/app/rentals/${rental.id}`}>Cancel</Link>
              </Button>
              <SubmitButton pending={pending} disabled={uploading}>
                Take back
              </SubmitButton>
            </div>
          </CardContent>
        </Card>
      </form>

      <ConfirmDialog
        open={pendingBody !== null}
        title={`Take back ${rental.booking.reference}?`}
        description={
          <>
            The rental is closed as returned
            {pendingBody?.returnedAt
              ? ` at ${formatDateTime(pendingBody.returnedAt, tz)}`
              : ' as of now'}
            , and each unit is released or held back as you marked it.{' '}
            {pendingBody?.waiveLateFee
              ? 'No late fee is charged.'
              : fee && !isZeroMoney(fee.lateFee)
                ? `A late fee of about ${money(fee.lateFee)} is added; the exact amount is worked out at the moment of the return.`
                : 'Any late fee is worked out at the moment of the return.'}{' '}
            This cannot be undone.
          </>
        }
        confirmLabel="Take back"
        pending={pending}
        onCancel={() => setPendingBody(null)}
        onConfirm={() => {
          if (pendingBody) takeBack.mutate(pendingBody);
        }}
      />
    </>
  );
}

function CheckInLoader({ id }: { id: string }) {
  const rental = useQuery({
    queryKey: queryKeys.rentals.detail(id),
    queryFn: ({ signal }) => api.rentals.get(id, { signal }),
  });
  // What was entered stays on screen if a background refresh fails.
  if (rental.data) return <CheckInView key={rental.data.id} rental={rental.data} />;
  return (
    <>
      <PageHeader
        parents={[
          { href: '/app/rentals', label: 'Rentals' },
          { href: `/app/rentals/${id}`, label: 'Rental' },
        ]}
        title="Take back"
      />
      <Card>
        {rental.isPending ? (
          <RowsSkeleton label="Loading the rental" rows={8} />
        ) : (
          <ErrorState
            subject="this rental"
            error={rental.error}
            onRetry={() => void rental.refetch()}
            retrying={rental.isFetching}
          />
        )}
      </Card>
    </>
  );
}

export function CheckInPage({ id }: { id: string }) {
  return (
    <RequirePermission permission="rentals.read">
      <CheckInLoader id={id} />
    </RequirePermission>
  );
}
