'use client';

import {
  DAMAGE_SEVERITY_LABELS,
  INSPECTION_RESULT_LABELS,
  RENTAL_CHARGE_TYPE_LABELS,
  type InspectionInfo,
  type RentalAction,
  type RentalChargeInfo,
  type RentalDetail,
  type RentalItemInfo,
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { TimezoneNote } from '@/components/bookings/labels';
import { CONDITION_LABELS } from '@/components/catalog/labels';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { Detail, DetailList } from '@/components/detail-list';
import { DocumentChip } from '@/components/documents/document-chip';
import { RaiseMaintenanceRequest } from '@/components/maintenance/raise-from-damage';
import { PageHeader } from '@/components/page-header';
import { BookingFinancePanel } from '@/components/payments/booking-finance-panel';
import { AgreementSummary } from '@/components/rentals/agreement-panel';
import {
  DAMAGE_SEVERITY_VARIANTS,
  INSPECTION_RESULT_VARIANTS,
  readingParts,
  RentalStatusBadge,
} from '@/components/rentals/labels';
import { RequirePermission } from '@/components/require-permission';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDateTime, formatMoney } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';
import { ChargeDialog, ExtendDialog, WaiveDialog } from './rental-actions';

const PARENTS = [{ href: '/app/rentals', label: 'Rentals' }];

function ItemRow({ item, returned }: { item: RentalItemInfo; returned: boolean }) {
  const product = item.variant ? `${item.product.name} (${item.variant.name})` : item.product.name;
  const out = readingParts(item.outReadings);
  const back = readingParts(item.inReadings);
  return (
    <li className="flex flex-col gap-2 py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-medium">
          {item.quantity > 1 && `${item.quantity.toLocaleString()} × `}
          {item.label}
        </span>
        {item.label !== product && <span className="text-sm text-muted-foreground">{product}</span>}
        {item.quantityDamaged > 0 && (
          <Badge variant="warning">{item.quantityDamaged.toLocaleString()} damaged</Badge>
        )}
        {item.quantityMissing > 0 && (
          <Badge variant="danger">{item.quantityMissing.toLocaleString()} missing</Badge>
        )}
      </div>
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            At hand-over
          </dt>
          <dd className="break-words">
            {item.outCondition && <span>Condition: {CONDITION_LABELS[item.outCondition]}. </span>}
            {out.length > 0
              ? out.join(' · ')
              : !item.outCondition && <span className="text-muted-foreground">Nothing noted.</span>}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            At return
          </dt>
          <dd className="break-words">
            {!returned ? (
              <span className="text-muted-foreground">Still out.</span>
            ) : (
              <>
                {item.inCondition && <span>Condition: {CONDITION_LABELS[item.inCondition]}. </span>}
                {back.length > 0
                  ? back.join(' · ')
                  : !item.inCondition && (
                      <span className="text-muted-foreground">Nothing noted.</span>
                    )}
              </>
            )}
          </dd>
        </div>
      </dl>
    </li>
  );
}

function InspectionBlock({
  inspection,
  rental,
}: {
  inspection: InspectionInfo;
  rental: RentalDetail;
}) {
  const money = (amount: string) => formatMoney(amount, rental.currency);
  const empty =
    !inspection.condition &&
    !inspection.notes &&
    inspection.items.length === 0 &&
    inspection.photos.length === 0 &&
    inspection.damages.length === 0;
  return (
    <li className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="font-medium">
          {inspection.label}
          {inspection.condition && (
            <span className="font-normal text-muted-foreground">
              {' '}
              · {CONDITION_LABELS[inspection.condition]}
            </span>
          )}
        </span>
        <span className="text-xs text-muted-foreground">
          {inspection.performedBy?.name ?? 'Someone no longer on the team'} ·{' '}
          {formatDateTime(inspection.performedAt, rental.timezone)}
        </span>
      </div>
      {empty && <p className="text-sm text-muted-foreground">Nothing was recorded.</p>}
      {inspection.items.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {inspection.items.map((check, index) => (
            <li
              key={`${check.label}-${index}`}
              className="flex flex-wrap items-center gap-2 text-sm"
            >
              <Badge variant={INSPECTION_RESULT_VARIANTS[check.result]}>
                {INSPECTION_RESULT_LABELS[check.result]}
              </Badge>
              <span className="break-words">{check.label}</span>
              {check.notes && (
                <span className="break-words text-muted-foreground">— {check.notes}</span>
              )}
            </li>
          ))}
        </ul>
      )}
      {inspection.notes && (
        <p className="whitespace-pre-wrap break-words text-sm">{inspection.notes}</p>
      )}
      {inspection.damages.length > 0 && (
        <ul className="flex flex-col gap-2">
          {inspection.damages.map((damage) => (
            <li
              key={damage.id}
              className="flex flex-col gap-1 rounded-md border border-border p-3 text-sm"
            >
              <span className="flex flex-wrap items-center gap-2">
                <Badge variant={DAMAGE_SEVERITY_VARIANTS[damage.severity]}>
                  {DAMAGE_SEVERITY_LABELS[damage.severity]} damage
                </Badge>
                {damage.status === 'RESOLVED' && <Badge variant="success">Resolved</Badge>}
              </span>
              <span className="whitespace-pre-wrap break-words">{damage.description}</span>
              <span className="text-xs text-muted-foreground">
                {damage.estimatedCost !== null
                  ? `Estimated cost ${money(damage.estimatedCost)}`
                  : 'No cost estimate'}{' '}
                ·{' '}
                {damage.charge
                  ? `Charged ${money(damage.charge.amount)}${damage.charge.status === 'WAIVED' ? ' (waived)' : ''}`
                  : 'Not charged'}
              </span>
              <RaiseMaintenanceRequest damage={damage} />
            </li>
          ))}
        </ul>
      )}
      {inspection.photos.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label={`Photographs of ${inspection.label}`}>
          {inspection.photos.map((photo) => (
            <li key={photo.id} className="max-w-full">
              <DocumentChip document={photo} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function InspectionsCard({ rental, type }: { rental: RentalDetail; type: InspectionInfo['type'] }) {
  const inspections = rental.inspections.filter((inspection) => inspection.type === type);
  return (
    <Card>
      <CardHeader>
        <CardTitle>{type === 'CHECK_OUT' ? 'Hand-over inspection' : 'Return inspection'}</CardTitle>
        <CardDescription>
          Photographs open one at a time when you choose them. Each opening is recorded.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {inspections.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {type === 'CHECK_OUT'
              ? 'Nothing was recorded at the hand-over.'
              : rental.status === 'RETURNED'
                ? 'Nothing was recorded at the return.'
                : 'Recorded when the units are taken back.'}
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {inspections.map((inspection) => (
              <InspectionBlock key={inspection.id} inspection={inspection} rental={rental} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function ChargesCard({
  rental,
  canAdd,
  canWaive,
  onAdd,
  onWaive,
}: {
  rental: RentalDetail;
  canAdd: boolean;
  canWaive: boolean;
  onAdd: () => void;
  onWaive: (charge: RentalChargeInfo) => void;
}) {
  const money = (amount: string) => formatMoney(amount, rental.currency);
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          <CardTitle>Charges during the rental</CardTitle>
          <CardDescription>
            On top of the booking&rsquo;s own price of {money(rental.bookingTotal)}, which includes
            a refundable deposit of {money(rental.bookingDeposit)}.
          </CardDescription>
        </div>
        {canAdd && (
          <Button variant="outline" size="sm" onClick={onAdd}>
            Add charge
          </Button>
        )}
      </CardHeader>
      {rental.charges.length === 0 ? (
        <CardContent>
          <p className="text-sm text-muted-foreground">No charges have been added.</p>
        </CardContent>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Charge</TableHead>
              <TableHead>Added</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead>Status</TableHead>
              {canWaive && <TableHead className="text-right">Actions</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rental.charges.map((charge) => (
              <TableRow key={charge.id}>
                <TableCell>
                  <span className="font-medium">{RENTAL_CHARGE_TYPE_LABELS[charge.type]}</span>
                  <span className="block break-words text-sm text-muted-foreground">
                    {charge.description}
                  </span>
                </TableCell>
                <TableCell className="whitespace-nowrap text-sm">
                  {formatDateTime(charge.createdAt, rental.timezone)}
                  <span className="block text-xs text-muted-foreground">
                    {charge.createdBy?.name ?? 'Automatically'}
                  </span>
                </TableCell>
                <TableCell
                  className={`whitespace-nowrap text-right tabular-nums ${charge.status === 'WAIVED' ? 'text-muted-foreground line-through' : ''}`}
                >
                  {money(charge.amount)}
                </TableCell>
                <TableCell>
                  {charge.status === 'WAIVED' ? (
                    <>
                      <Badge variant="neutral">Waived</Badge>
                      {charge.waivedReason && (
                        <span className="mt-1 block max-w-xs break-words text-xs text-muted-foreground">
                          {charge.waivedReason}
                        </span>
                      )}
                    </>
                  ) : (
                    <Badge variant="warning">Owed</Badge>
                  )}
                </TableCell>
                {canWaive && (
                  <TableCell className="text-right">
                    {charge.status === 'PENDING' && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-destructive"
                        aria-label={`Waive ${RENTAL_CHARGE_TYPE_LABELS[charge.type]}: ${charge.description}`}
                        onClick={() => onWaive(charge)}
                      >
                        Waive
                      </Button>
                    )}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <div className="flex flex-col gap-2 border-t border-border px-5 py-4">
        <div className="flex items-baseline justify-between gap-4 text-sm">
          <span className="font-medium">Total of these charges</span>
          <span className="text-base font-semibold tabular-nums">
            {money(rental.chargesOutstanding)}
          </span>
        </div>
        <p className="text-xs text-muted-foreground">
          Waived charges are not counted. What has been paid towards these charges is shown under
          Payments and deposit.
        </p>
      </div>
    </Card>
  );
}

function RentalView({ rental }: { rental: RentalDetail }) {
  const { can } = useAuth();
  const [extending, setExtending] = useState(false);
  const [charging, setCharging] = useState(false);
  const [waiving, setWaiving] = useState<RentalChargeInfo | null>(null);
  const allowed = (action: RentalAction) => rental.actions.includes(action);
  const tz = rental.timezone;
  const money = (amount: string) => formatMoney(amount, rental.currency);
  const returned = rental.status === 'RETURNED';

  return (
    <>
      <PageHeader
        parents={PARENTS}
        title={rental.booking.reference}
        description={`${rental.customer.displayName} · ${rental.itemSummary}`}
        badge={<RentalStatusBadge status={rental.status} overdue={rental.overdue} />}
        actions={
          (allowed('check_in') || allowed('extend')) && (
            <div className="flex flex-wrap gap-2">
              {allowed('check_in') && (
                <Button asChild>
                  <Link href={`/app/rentals/${rental.id}/check-in`}>Take back</Link>
                </Button>
              )}
              {allowed('extend') && (
                <Button variant="outline" onClick={() => setExtending(true)}>
                  Extend
                </Button>
              )}
            </div>
          )
        }
      />

      {rental.overdue && (
        <Alert variant="danger" title={`Overdue since ${formatDateTime(rental.dueAt, tz)}`}>
          A late fee is worked out when the units are taken back.
        </Alert>
      )}
      {rental.withoutContract && (
        <Alert variant="warning" title="Handed over without an acknowledged agreement">
          No agreement the customer accepted was on file when this rental went out.
        </Alert>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Rental</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            <DetailList>
              <Detail label="Booking">
                {can('bookings.read') ? (
                  <TextLink href={`/app/bookings/${rental.booking.id}`}>
                    {rental.booking.reference}
                  </TextLink>
                ) : (
                  rental.booking.reference
                )}
              </Detail>
              <Detail label="Branch">{rental.branch.name}</Detail>
              <Detail label="Handed over">
                {formatDateTime(rental.checkedOutAt, tz)}
                <span className="block text-xs font-normal text-muted-foreground">
                  by {rental.checkedOutBy?.name ?? 'someone no longer on the team'}
                </span>
              </Detail>
              <Detail label="Due back">{formatDateTime(rental.dueAt, tz)}</Detail>
              <Detail label="Returned">
                {rental.returnedAt ? (
                  <>
                    {formatDateTime(rental.returnedAt, tz)}
                    <span className="block text-xs font-normal text-muted-foreground">
                      taken back by {rental.checkedInBy?.name ?? 'someone no longer on the team'}
                    </span>
                  </>
                ) : (
                  'Not yet'
                )}
              </Detail>
            </DetailList>
            <TimezoneNote timezone={tz} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Customer</CardTitle>
          </CardHeader>
          <CardContent>
            <DetailList>
              <Detail label="Name">
                {can('customers.read') ? (
                  <TextLink href={`/app/customers/${rental.customer.id}`}>
                    {rental.customer.displayName}
                  </TextLink>
                ) : (
                  rental.customer.displayName
                )}
              </Detail>
              <Detail label="Email">{rental.customerContact.email ?? '—'}</Detail>
              <Detail label="Phone">{rental.customerContact.phone || '—'}</Detail>
              <Detail label="Booking total">
                <span className="tabular-nums">{money(rental.bookingTotal)}</span>
              </Detail>
              <Detail label="Charges added during the rental">
                <span className="tabular-nums">{money(rental.chargesOutstanding)}</span>
              </Detail>
            </DetailList>
          </CardContent>
        </Card>
      </div>

      {(rental.checkOutNotes || rental.checkInNotes) && (
        <Card>
          <CardHeader>
            <CardTitle>Notes</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            {rental.checkOutNotes && (
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  At hand-over
                </p>
                <p className="whitespace-pre-wrap break-words">{rental.checkOutNotes}</p>
              </div>
            )}
            {rental.checkInNotes && (
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  At return
                </p>
                <p className="whitespace-pre-wrap break-words">{rental.checkInNotes}</p>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Items</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="flex flex-col divide-y divide-border">
            {rental.items.map((item) => (
              <ItemRow key={item.id} item={item} returned={returned} />
            ))}
          </ul>
        </CardContent>
      </Card>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <InspectionsCard rental={rental} type="CHECK_OUT" />
        <InspectionsCard rental={rental} type="CHECK_IN" />
      </div>

      <ChargesCard
        rental={rental}
        canAdd={allowed('add_charge')}
        canWaive={allowed('waive_charge')}
        onAdd={() => setCharging(true)}
        onWaive={setWaiving}
      />

      <BookingFinancePanel bookingId={rental.booking.id} />

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Extensions</CardTitle>
            <CardDescription>Each time the due time was moved later.</CardDescription>
          </CardHeader>
          <CardContent>
            {rental.extensions.length === 0 ? (
              <p className="text-sm text-muted-foreground">This rental has not been extended.</p>
            ) : (
              <ol className="flex flex-col divide-y divide-border">
                {rental.extensions.map((extension) => (
                  <li key={extension.id} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 text-sm">
                      <span>
                        <span className="text-muted-foreground">
                          {formatDateTime(extension.previousDueAt, tz)}
                        </span>{' '}
                        <span aria-hidden="true">→</span>
                        <span className="sr-only">moved to</span>{' '}
                        <span className="font-medium">
                          {formatDateTime(extension.newDueAt, tz)}
                        </span>
                      </span>
                      <span className="tabular-nums">{money(extension.priceDelta)}</span>
                    </div>
                    {extension.reason && <p className="break-words text-sm">{extension.reason}</p>}
                    <p className="text-xs text-muted-foreground">
                      {extension.createdBy?.name ?? 'Someone no longer on the team'} ·{' '}
                      {formatDateTime(extension.createdAt, tz)}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Rental agreement</CardTitle>
          </CardHeader>
          <CardContent>
            {rental.contract ? (
              <AgreementSummary contract={rental.contract} timezone={tz} />
            ) : (
              <p className="text-sm text-muted-foreground">
                No agreement is on file for this rental.
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      <ExtendDialog rental={rental} open={extending} onClose={() => setExtending(false)} />
      <ChargeDialog rental={rental} open={charging} onClose={() => setCharging(false)} />
      <WaiveDialog rental={rental} charge={waiving} onClose={() => setWaiving(null)} />
    </>
  );
}

function RentalLoader({ id }: { id: string }) {
  const rental = useQuery({
    queryKey: queryKeys.rentals.detail(id),
    queryFn: ({ signal }) => api.rentals.get(id, { signal }),
  });
  // Data from an earlier load stays on screen if a background refresh fails.
  if (rental.data) return <RentalView key={rental.data.id} rental={rental.data} />;
  return (
    <>
      <PageHeader parents={PARENTS} title="Rental" />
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

export function RentalDetailPage({ id }: { id: string }) {
  return (
    <RequirePermission permission="rentals.read">
      <RentalLoader id={id} />
    </RequirePermission>
  );
}
