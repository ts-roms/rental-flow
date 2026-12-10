'use client';

import { ApiError } from '@rentflow/sdk';
import {
  CUSTOMER_DOCUMENT_TYPE_LABELS,
  RentalErrorCodes,
  type CheckOutReadiness,
  type CheckOutUnit,
} from '@rentflow/types';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  ConfirmDialog,
  Field,
  Textarea,
} from '@rentflow/ui';
import { checkOutSchema, type CheckOutBody } from '@rentflow/validation';
import { useMutation, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useId, useState, type FormEvent } from 'react';
import { BookingStatusBadge, formatPeriod, TimezoneNote } from '@/components/bookings/labels';
import { ASSET_STATUS } from '@/components/catalog/labels';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { Detail, DetailList } from '@/components/detail-list';
import { PageHeader } from '@/components/page-header';
import { TakePaymentButton } from '@/components/payments/booking-finance-panel';
import { apiFieldErrors, issueErrors, type FieldErrors } from '@/components/pricing/form-issues';
import { AgreementPanel } from '@/components/rentals/agreement-panel';
import {
  inspectionBody,
  InspectionFields,
  newInspectionDraft,
  type InspectionDraft,
} from '@/components/rentals/inspection-fields';
import { useRentalSaved } from '@/components/rentals/use-rental-saved';
import { RequirePermission } from '@/components/require-permission';
import { SubmitButton } from '@/components/submit-button';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { errorMessage, hasErrorCode } from '@/lib/errors';
import { formatCalendarDate, formatMoney } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';

const draftFor = (unit: CheckOutUnit) => newInspectionDraft(unit.asset?.condition ?? '');

/** True when the person recorded something about the unit, so there is something to send. */
function isTouched(unit: CheckOutUnit, draft: InspectionDraft): boolean {
  return (
    draft.odometer.trim() !== '' ||
    draft.fuelPercent.trim() !== '' ||
    draft.accessories.trim() !== '' ||
    draft.readingNotes.trim() !== '' ||
    draft.notes.trim() !== '' ||
    draft.checklist.length > 0 ||
    draft.photos.length > 0 ||
    (unit.asset !== null && draft.condition !== '' && draft.condition !== unit.asset.condition)
  );
}

function CustomerCard({ readiness }: { readiness: CheckOutReadiness }) {
  const { can } = useAuth();
  const { customer } = readiness;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Customer</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <DetailList>
          <Detail label="Name">
            {can('customers.read') ? (
              <TextLink href={`/app/customers/${customer.id}`}>{customer.displayName}</TextLink>
            ) : (
              customer.displayName
            )}
          </Detail>
          <Detail label="Email">{customer.email ?? '—'}</Detail>
          <Detail label="Phone">{customer.phone || '—'}</Detail>
        </DetailList>
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium">Documents on file</p>
          {customer.documents.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              None.{' '}
              {can('customers.manage') && 'Add them on the customer’s page before handing over.'}
            </p>
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {customer.documents.map((document) => (
                <li
                  key={document.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm first:pt-0 last:pb-0"
                >
                  <span className="min-w-0 break-words">
                    <span className="font-medium">
                      {CUSTOMER_DOCUMENT_TYPE_LABELS[document.type]}
                    </span>
                    {document.label && ` · ${document.label}`}
                    {document.expiresOn && (
                      <span className="block text-xs text-muted-foreground">
                        {document.expired ? 'Expired' : 'Expires'}{' '}
                        {formatCalendarDate(document.expiresOn)}
                      </span>
                    )}
                  </span>
                  <span className="flex flex-wrap gap-1.5">
                    {document.verifiedAt ? (
                      <Badge variant="success">Verified</Badge>
                    ) : (
                      <Badge variant="warning">Not verified</Badge>
                    )}
                    {document.expired && <Badge variant="danger">Expired</Badge>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function CheckOutView({ readiness }: { readiness: CheckOutReadiness }) {
  const { can } = useAuth();
  const router = useRouter();
  const saved = useRentalSaved();
  const baseId = useId();
  const { booking, customer, units } = readiness;
  const tz = booking.timezone;
  const canProcess = can('rentals.process');
  const canManage = can('rentals.manage');
  const parents = [
    { href: '/app/bookings', label: 'Bookings' },
    { href: `/app/bookings/${booking.id}`, label: booking.reference },
  ];

  const [drafts, setDrafts] = useState<Record<string, InspectionDraft>>({});
  const [notes, setNotes] = useState('');
  const [withoutContract, setWithoutContract] = useState(false);
  const [withoutPayment, setWithoutPayment] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [pendingBody, setPendingBody] = useState<CheckOutBody | null>(null);

  const handOver = useMutation({
    mutationFn: (body: CheckOutBody) => api.rentals.checkOut(body),
    onSuccess: (rental) => {
      saved('Handed over', rental, { units: true });
      router.push(`/app/rentals/${rental.id}`);
    },
    onError: () => setPendingBody(null),
  });

  const changeDraft = useCallback(
    (unit: CheckOutUnit, change: (draft: InspectionDraft) => InspectionDraft) =>
      setDrafts((current) => ({
        ...current,
        [unit.allocationId]: change(current[unit.allocationId] ?? draftFor(unit)),
      })),
    [],
  );
  const changeBusy = useCallback(
    (allocationId: string, value: boolean) =>
      setBusy((current) =>
        Boolean(current[allocationId]) === value ? current : { ...current, [allocationId]: value },
      ),
    [],
  );

  const uploading = Object.values(busy).some(Boolean);
  const skippingAgreement = readiness.needsContract && canManage && withoutContract;
  const paymentMissing = readiness.paymentProblems.length > 0;
  const skippingPayment = paymentMissing && canManage && withoutPayment;
  const blocked =
    (readiness.problems.length > 0 && !skippingAgreement) || (paymentMissing && !skippingPayment);
  const alreadyOut = booking.status === 'CHECKED_OUT' || booking.status === 'COMPLETED';
  const notReady = hasErrorCode(handOver.error, RentalErrorCodes.NOT_READY);
  const failureDetails = handOver.error instanceof ApiError ? handOver.error.details : [];

  function submit(event: FormEvent) {
    event.preventDefault();
    handOver.reset();
    // Only units with something recorded are sent; the rest go out as they are on record.
    const sent = units.filter((unit) => {
      const draft = drafts[unit.allocationId];
      return draft !== undefined && isTouched(unit, draft);
    });
    const body: CheckOutBody = {
      bookingId: booking.id,
      withoutContract: skippingAgreement,
      withoutPayment: skippingPayment,
      notes,
      units: sent.map((unit) => ({
        allocationId: unit.allocationId,
        ...inspectionBody(drafts[unit.allocationId] ?? draftFor(unit), unit.asset !== null),
      })),
    };
    const parsed = checkOutSchema.safeParse(body);
    if (!parsed.success) {
      // "units.2.notes" names a position among the units sent; the form keys them by unit.
      const found: Record<string, string> = {};
      for (const [path, message] of Object.entries(issueErrors(parsed.error.issues))) {
        const match = /^units\.(\d+)\.(.+)$/.exec(path);
        const unit = match ? sent[Number(match[1])] : undefined;
        found[unit && match ? `${unit.allocationId}.${match[2]}` : path] = message;
      }
      setErrors(found);
      return;
    }
    setErrors({});
    setPendingBody(body);
  }

  return (
    <>
      <PageHeader
        parents={parents}
        title="Hand over"
        description={`${booking.reference} · ${customer.displayName}`}
        badge={<BookingStatusBadge status={booking.status} />}
      />

      {alreadyOut && (
        <Alert variant="info" title="This booking has already been handed over">
          <TextLink href={`/app/bookings/${booking.id}`}>Back to the booking</TextLink>
        </Alert>
      )}
      {readiness.problems.length > 0 && !alreadyOut && (
        <Alert variant="danger" title="This booking cannot be handed over yet">
          <ul className="list-disc pl-5">
            {readiness.problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </Alert>
      )}
      {paymentMissing && !alreadyOut && (
        <Alert variant="danger" title="Payment is needed before the hand-over">
          <ul className="list-disc pl-5">
            {readiness.paymentProblems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
          {can('payments.record') && can('payments.read') ? (
            <div className="mt-3">
              <TakePaymentButton bookingId={booking.id} />
            </div>
          ) : (
            <p className="mt-2">Ask someone who records payments to take it.</p>
          )}
        </Alert>
      )}
      {readiness.warnings.length > 0 && (
        <Alert variant="warning" title="Worth a look before you hand over">
          <ul className="list-disc pl-5">
            {readiness.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </Alert>
      )}
      {!canProcess && (
        <Alert variant="info">
          You can see what is ready, but handing over needs a role that processes rentals.
        </Alert>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Booking</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            <DetailList>
              <Detail label="Reference">
                <TextLink href={`/app/bookings/${booking.id}`}>{booking.reference}</TextLink>
              </Detail>
              <Detail label="Branch">{booking.branch.name}</Detail>
              <Detail label="Period">{formatPeriod(booking.startsAt, booking.endsAt, tz)}</Detail>
              <Detail label="Total">
                <span className="tabular-nums">
                  {formatMoney(booking.totalAmount, booking.currency)}
                </span>
              </Detail>
              <Detail label="Of which refundable deposit">
                <span className="tabular-nums">
                  {formatMoney(booking.depositAmount, booking.currency)}
                </span>
              </Detail>
            </DetailList>
            <TimezoneNote timezone={tz} />
          </CardContent>
        </Card>
        <CustomerCard readiness={readiness} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Rental agreement</CardTitle>
          <CardDescription>
            The customer reads the agreement and you record that they accepted it. That record is
            not an electronic signature.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <AgreementPanel
            bookingId={booking.id}
            contract={readiness.contract}
            customerName={customer.displayName}
            timezone={tz}
          />
        </CardContent>
      </Card>

      <form onSubmit={submit} noValidate className="flex flex-col gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Units going out</CardTitle>
            <CardDescription>
              Everything here is optional. What you record is kept with the rental and compared at
              the return.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {units.length === 0 ? (
              <p className="text-sm text-muted-foreground">This booking holds no units.</p>
            ) : (
              <ul className="flex flex-col divide-y divide-border">
                {units.map((unit) => {
                  const product = unit.variant
                    ? `${unit.product.name} (${unit.variant.name})`
                    : unit.product.name;
                  const status = unit.asset ? ASSET_STATUS[unit.asset.operationalStatus] : null;
                  return (
                    <li
                      key={unit.allocationId}
                      className="flex flex-col gap-4 py-5 first:pt-0 last:pb-0"
                    >
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <h3 className="font-medium">
                          {unit.quantity > 1 && `${unit.quantity.toLocaleString()} × `}
                          {unit.label}
                        </h3>
                        {unit.label !== product && (
                          <span className="text-sm text-muted-foreground">{product}</span>
                        )}
                        {status && unit.asset?.operationalStatus !== 'AVAILABLE' && (
                          <Badge variant={status.variant}>{status.label}</Badge>
                        )}
                      </div>
                      <InspectionFields
                        draft={drafts[unit.allocationId] ?? draftFor(unit)}
                        onChange={(change) => changeDraft(unit, change)}
                        error={(path) => errors[`${unit.allocationId}.${path}`]}
                        bookingId={booking.id}
                        subject={unit.label}
                        hasAsset={unit.asset !== null}
                        disabled={!canProcess || handOver.isPending}
                        onBusyChange={(value) => changeBusy(unit.allocationId, value)}
                      />
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Finish</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <Field label="Notes on the hand-over (optional)" error={errors.notes}>
              {(props) => (
                <Textarea
                  rows={3}
                  maxLength={1000}
                  disabled={!canProcess}
                  {...props}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                />
              )}
            </Field>

            {readiness.needsContract && canManage && (
              <div className="flex items-start gap-3">
                <Checkbox
                  id={`${baseId}-without`}
                  className="mt-0.5"
                  checked={withoutContract}
                  onChange={(event) => setWithoutContract(event.target.checked)}
                />
                <label htmlFor={`${baseId}-without`} className="text-sm">
                  <span className="font-medium">Hand over without an acknowledged agreement</span>
                  <span className="block text-muted-foreground">
                    The rental is marked as having gone out with no agreement the customer accepted.
                    Your name is recorded with it.
                  </span>
                </label>
              </div>
            )}

            {paymentMissing && canManage && !alreadyOut && (
              <div className="flex items-start gap-3">
                <Checkbox
                  id={`${baseId}-unpaid`}
                  className="mt-0.5"
                  checked={withoutPayment}
                  onChange={(event) => setWithoutPayment(event.target.checked)}
                />
                <label htmlFor={`${baseId}-unpaid`} className="text-sm">
                  <span className="font-medium">Hand over before payment</span>
                  <span className="block text-muted-foreground">
                    The units go out although what your business asks to be paid first has not been
                    paid. The customer still owes it, and your name is recorded with the rental.
                  </span>
                </label>
              </div>
            )}

            {errors.units && <Alert variant="danger">{errors.units}</Alert>}
            {handOver.isError && (
              <Alert variant="danger" title="The booking was not handed over">
                {notReady && failureDetails.length > 0 ? (
                  <ul className="list-disc pl-5">
                    {failureDetails.map((detail) => (
                      <li key={detail.message}>{detail.message}</li>
                    ))}
                  </ul>
                ) : (
                  <>
                    <p>{errorMessage(handOver.error)}</p>
                    {Object.entries(apiFieldErrors(handOver.error)).length > 0 && (
                      <ul className="mt-1 list-disc pl-5">
                        {Object.entries(apiFieldErrors(handOver.error)).map(([path, message]) => (
                          <li key={path}>{message}</li>
                        ))}
                      </ul>
                    )}
                  </>
                )}
              </Alert>
            )}
            {Object.keys(errors).length > 0 && (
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
              {blocked && !alreadyOut && (
                <span className="text-sm text-muted-foreground">
                  Clear what is listed at the top first.
                </span>
              )}
              <Button asChild variant="outline">
                <Link href={`/app/bookings/${booking.id}`}>Cancel</Link>
              </Button>
              {canProcess && (
                <SubmitButton
                  pending={handOver.isPending}
                  disabled={blocked || alreadyOut || uploading}
                >
                  Hand over
                </SubmitButton>
              )}
            </div>
          </CardContent>
        </Card>
      </form>

      <ConfirmDialog
        open={pendingBody !== null}
        title={`Hand over ${booking.reference}?`}
        description={
          <>
            {units.length === 1 ? 'The unit is' : `All ${units.length} units are`} recorded as out
            with {customer.displayName} from now. This cannot be undone; the rental ends when you
            take the units back.
            {skippingAgreement && ' No acknowledged agreement is on file for it.'}
            {skippingPayment && ' What is asked to be paid before the hand-over has not been paid.'}
          </>
        }
        confirmLabel="Hand over"
        pending={handOver.isPending}
        onCancel={() => setPendingBody(null)}
        onConfirm={() => {
          if (pendingBody) handOver.mutate(pendingBody);
        }}
      />
    </>
  );
}

function CheckOutLoader({ bookingId }: { bookingId: string }) {
  const readiness = useQuery({
    queryKey: queryKeys.rentals.readiness(bookingId),
    queryFn: ({ signal }) => api.rentals.readiness(bookingId, { signal }),
  });
  // What was entered stays on screen if a background refresh fails.
  if (readiness.data) return <CheckOutView readiness={readiness.data} />;
  return (
    <>
      <PageHeader
        parents={[
          { href: '/app/bookings', label: 'Bookings' },
          { href: `/app/bookings/${bookingId}`, label: 'Booking' },
        ]}
        title="Hand over"
      />
      <Card>
        {readiness.isPending ? (
          <RowsSkeleton label="Loading what is needed for the hand-over" rows={8} />
        ) : (
          <ErrorState
            subject="this hand-over"
            error={readiness.error}
            onRetry={() => void readiness.refetch()}
            retrying={readiness.isFetching}
          />
        )}
      </Card>
    </>
  );
}

export function CheckOutPage({ bookingId }: { bookingId: string }) {
  return (
    <RequirePermission permission="rentals.read">
      <CheckOutLoader bookingId={bookingId} />
    </RequirePermission>
  );
}
