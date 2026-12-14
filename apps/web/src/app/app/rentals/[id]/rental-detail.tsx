'use client';

import {
  DAMAGE_SEVERITY_LABELS,
  INSPECTION_RESULT_LABELS,
  RENTAL_CHARGE_TYPE_LABELS,
  type InspectionInfo,
  type RentalAction,
  type RentalChargeInfo,
  type RentalChargeType,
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
  cn,
} from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRightLeft,
  CalendarClock,
  CalendarPlus,
  ClipboardCheck,
  FileSignature,
  Hammer,
  Mail,
  MapPin,
  PackageCheck,
  PackageX,
  Phone,
  Receipt,
  Timer,
  Undo2,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { TimezoneNote } from '@/components/bookings/labels';
import { CONDITION_LABELS } from '@/components/catalog/labels';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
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
import { isZeroMoney } from '@/components/rentals/money';
import { RequirePermission } from '@/components/require-permission';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDateTime, formatMoney } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';
import { ChargeDialog, ExtendDialog, WaiveDialog } from './rental-actions';

const PARENTS = [{ href: '/app/rentals', label: 'Rentals' }];

/** The picture for each kind of charge. */
const CHARGE_ICONS: Record<RentalChargeType, LucideIcon> = {
  EXTENSION: CalendarPlus,
  LATE_FEE: Timer,
  DAMAGE: Hammer,
  MISSING_ITEM: PackageX,
  SERVICE: Wrench,
};

/** A section's title with its icon tile, and what it holds. */
function SectionTitle({
  icon: Icon,
  title,
  description,
}: {
  icon: LucideIcon;
  title: string;
  description?: ReactNode;
}) {
  return (
    <div className="flex items-start gap-3">
      <span
        aria-hidden="true"
        className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"
      >
        <Icon className="size-[1.125rem]" />
      </span>
      <div className="flex min-w-0 flex-col gap-1">
        <CardTitle>{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </div>
    </div>
  );
}

/** A span of time in words, to the two largest units: "3 days 4 hours", "45 minutes". */
function spanWords(ms: number): string {
  const minutes = Math.max(0, Math.round(Math.abs(ms) / 60_000));
  const unit = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
  if (minutes < 60) return minutes < 1 ? 'under a minute' : unit(minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const rest = minutes % 60;
    return rest ? `${unit(hours, 'hour')} ${unit(rest, 'minute')}` : unit(hours, 'hour');
  }
  const days = Math.floor(hours / 24);
  const rest = hours % 24;
  return rest ? `${unit(days, 'day')} ${unit(rest, 'hour')}` : unit(days, 'day');
}

/** Where the rental stands against its due time, in words and a tone. */
function standing(rental: RentalDetail, now: number): { text: string; tone: string } {
  const due = Date.parse(rental.dueAt);
  if (rental.returnedAt) {
    const late = Date.parse(rental.returnedAt) - due;
    return late > 60_000
      ? { text: `Came back ${spanWords(late)} late`, tone: 'text-destructive' }
      : { text: 'Came back on time', tone: 'text-success' };
  }
  const left = due - now;
  if (left < 0) return { text: `${spanWords(left)} late`, tone: 'text-destructive' };
  return {
    text: `Due back in ${spanWords(left)}`,
    tone: left < 86_400_000 ? 'text-warning' : 'text-foreground',
  };
}

/** One point in the rental's period: handed over, due back, or returned. */
function Milestone({
  icon: Icon,
  label,
  when,
  done,
  danger,
  children,
}: {
  icon: LucideIcon;
  label: string;
  when: string;
  done: boolean;
  danger?: boolean;
  children?: ReactNode;
}) {
  return (
    <li className="flex min-w-0 gap-3">
      <span
        aria-hidden="true"
        className={cn(
          'inline-flex size-9 shrink-0 items-center justify-center rounded-full border-2',
          danger
            ? 'border-destructive bg-destructive/10 text-destructive'
            : done
              ? 'border-primary bg-primary text-primary-foreground'
              : 'border-border bg-card text-muted-foreground',
        )}
      >
        <Icon className="size-4" />
      </span>
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {label}
        </span>
        <span className="font-semibold">{when}</span>
        {children}
      </div>
    </li>
  );
}

/** The period at a glance: when it went out, when it is due, when it came back. */
function PeriodCard({ rental }: { rental: RentalDetail }) {
  const { can } = useAuth();
  const [now] = useState(() => Date.now());
  const tz = rental.timezone;
  const money = (amount: string) => formatMoney(amount, rental.currency);
  const from = Date.parse(rental.checkedOutAt);
  const to = Date.parse(rental.dueAt);
  const end = rental.returnedAt ? Date.parse(rental.returnedAt) : now;
  const share = to > from ? Math.min(1, Math.max(0, (end - from) / (to - from))) : 1;
  const late = rental.overdue || (rental.returnedAt !== null && end > to + 60_000);
  const where = standing(rental, now);
  const nobody = 'someone no longer on the team';

  return (
    <Card>
      <CardContent className="flex flex-col gap-5 pt-5">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div className="flex flex-col gap-0.5">
            <span className="text-sm text-muted-foreground">
              {rental.returnedAt ? 'This rental is closed' : 'This rental is out'}
            </span>
            <span className={cn('text-2xl font-semibold tracking-tight', where.tone)}>
              {where.text}
            </span>
          </div>
          <span className="text-sm text-muted-foreground">
            {spanWords(to - from)} in all
            {rental.extensions.length > 0 &&
              `, extended ${rental.extensions.length === 1 ? 'once' : `${rental.extensions.length} times`}`}
          </span>
        </div>

        <div className="flex flex-col gap-1.5">
          <span aria-hidden="true" className="block h-2 overflow-hidden rounded-full bg-muted">
            <span
              className={cn(
                'block h-full rounded-full',
                late ? 'bg-destructive' : rental.returnedAt ? 'bg-success' : 'bg-primary',
              )}
              style={{ width: `${Math.round(share * 100)}%` }}
            />
          </span>
        </div>

        <ol aria-label="The rental period" className="grid gap-5 md:grid-cols-3">
          <Milestone
            icon={ArrowRightLeft}
            label="Handed over"
            when={formatDateTime(rental.checkedOutAt, tz)}
            done
          >
            <span className="text-xs text-muted-foreground">
              by {rental.checkedOutBy?.name ?? nobody}
            </span>
            {rental.checkOutNotes && (
              <p className="mt-1 whitespace-pre-wrap break-words rounded-md bg-muted px-2.5 py-1.5 text-sm">
                {rental.checkOutNotes}
              </p>
            )}
          </Milestone>
          <Milestone
            icon={CalendarClock}
            label="Due back"
            when={formatDateTime(rental.dueAt, tz)}
            done={rental.returnedAt !== null}
            danger={rental.overdue}
          >
            {rental.overdue && (
              <span className="text-xs font-medium text-destructive">Overdue</span>
            )}
          </Milestone>
          <Milestone
            icon={Undo2}
            label="Returned"
            when={rental.returnedAt ? formatDateTime(rental.returnedAt, tz) : 'Not yet'}
            done={rental.returnedAt !== null}
          >
            {rental.returnedAt && (
              <span className="text-xs text-muted-foreground">
                taken back by {rental.checkedInBy?.name ?? nobody}
              </span>
            )}
            {rental.checkInNotes && (
              <p className="mt-1 whitespace-pre-wrap break-words rounded-md bg-muted px-2.5 py-1.5 text-sm">
                {rental.checkInNotes}
              </p>
            )}
          </Milestone>
        </ol>
        <TimezoneNote timezone={tz} />
      </CardContent>

      <dl className="grid gap-px overflow-hidden rounded-b-xl border-t border-border bg-border sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex flex-col gap-1 bg-card px-5 py-4">
          <dt className="text-xs text-muted-foreground">Customer</dt>
          <dd className="flex min-w-0 flex-col gap-1">
            <span className="font-medium">
              {can('customers.read') ? (
                <TextLink href={`/app/customers/${rental.customer.id}`}>
                  {rental.customer.displayName}
                </TextLink>
              ) : (
                rental.customer.displayName
              )}
            </span>
            {rental.customerContact.email && (
              <a
                href={`mailto:${rental.customerContact.email}`}
                className="inline-flex min-w-0 items-center gap-1.5 break-all text-xs text-muted-foreground hover:text-foreground"
              >
                <Mail aria-hidden="true" className="size-3.5 shrink-0" />
                {rental.customerContact.email}
              </a>
            )}
            {rental.customerContact.phone && (
              <a
                href={`tel:${rental.customerContact.phone}`}
                className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
              >
                <Phone aria-hidden="true" className="size-3.5" />
                {rental.customerContact.phone}
              </a>
            )}
          </dd>
        </div>
        <div className="flex flex-col gap-1 bg-card px-5 py-4">
          <dt className="text-xs text-muted-foreground">Booking</dt>
          <dd className="flex flex-col gap-1">
            <span className="font-mono font-medium">
              {can('bookings.read') ? (
                <TextLink href={`/app/bookings/${rental.booking.id}`}>
                  {rental.booking.reference}
                </TextLink>
              ) : (
                rental.booking.reference
              )}
            </span>
            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <MapPin aria-hidden="true" className="size-3.5" />
              {rental.branch.name}
            </span>
          </dd>
        </div>
        <div className="flex flex-col gap-1 bg-card px-5 py-4">
          <dt className="text-xs text-muted-foreground">Booking total</dt>
          <dd className="text-lg font-semibold tabular-nums">{money(rental.bookingTotal)}</dd>
        </div>
        <div className="flex flex-col gap-1 bg-card px-5 py-4">
          <dt className="text-xs text-muted-foreground">Charges added during the rental</dt>
          <dd
            className={cn(
              'text-lg font-semibold tabular-nums',
              !isZeroMoney(rental.chargesOutstanding) && 'text-destructive',
            )}
          >
            {money(rental.chargesOutstanding)}
          </dd>
        </div>
      </dl>
    </Card>
  );
}

function ItemRow({ item, returned }: { item: RentalItemInfo; returned: boolean }) {
  const product = item.variant ? `${item.product.name} (${item.variant.name})` : item.product.name;
  const out = readingParts(item.outReadings);
  const back = readingParts(item.inReadings);
  return (
    <li className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span
          aria-hidden="true"
          className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground"
        >
          <PackageCheck className="size-4" />
        </span>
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
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div className="rounded-lg border border-border px-3 py-2">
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
        <div
          className={cn(
            'rounded-lg border px-3 py-2',
            returned ? 'border-border' : 'border-dashed border-border',
          )}
        >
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

function InspectionColumn({
  rental,
  type,
}: {
  rental: RentalDetail;
  type: InspectionInfo['type'];
}) {
  const inspections = rental.inspections.filter((inspection) => inspection.type === type);
  return (
    <section
      aria-label={type === 'CHECK_OUT' ? 'Hand-over inspection' : 'Return inspection'}
      className="flex min-w-0 flex-col gap-3"
    >
      <h3 className="text-sm font-semibold">
        {type === 'CHECK_OUT' ? 'Hand-over inspection' : 'Return inspection'}
      </h3>
      {inspections.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-3 py-4 text-sm text-muted-foreground">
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
    </section>
  );
}

function InspectionsCard({ rental }: { rental: RentalDetail }) {
  return (
    <Card>
      <CardHeader>
        <SectionTitle
          icon={ClipboardCheck}
          title="Inspections"
          description="Photographs open one at a time when you choose them. Each opening is recorded."
        />
      </CardHeader>
      <CardContent className="grid gap-6 md:grid-cols-2 md:divide-x md:divide-border [&>*:last-child]:md:pl-6">
        <InspectionColumn rental={rental} type="CHECK_OUT" />
        <InspectionColumn rental={rental} type="CHECK_IN" />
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
        <SectionTitle
          icon={Receipt}
          title="Charges during the rental"
          description={
            <>
              On top of the booking&rsquo;s own price of {money(rental.bookingTotal)}, which
              includes a refundable deposit of {money(rental.bookingDeposit)}.
            </>
          }
        />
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
            {rental.charges.map((charge) => {
              const Icon = CHARGE_ICONS[charge.type];
              return (
                <TableRow key={charge.id}>
                  <TableCell className="min-w-64">
                    <span className="flex items-start gap-3">
                      <span
                        aria-hidden="true"
                        className={cn(
                          'inline-flex size-8 shrink-0 items-center justify-center rounded-lg',
                          charge.status === 'WAIVED'
                            ? 'bg-muted text-muted-foreground'
                            : 'bg-warning/15 text-warning',
                        )}
                      >
                        <Icon className="size-4" />
                      </span>
                      <span className="min-w-0">
                        <span className="font-medium">
                          {RENTAL_CHARGE_TYPE_LABELS[charge.type]}
                        </span>
                        <span className="block break-words text-sm text-muted-foreground">
                          {charge.description}
                        </span>
                      </span>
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
              );
            })}
          </TableBody>
        </Table>
      )}
      <div className="flex flex-col gap-2 border-t border-border bg-muted/30 px-5 py-4">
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

      <PeriodCard rental={rental} />

      <Card>
        <CardHeader>
          <SectionTitle
            icon={PackageCheck}
            title="Items"
            description={
              returned
                ? 'What went out, and how it came back.'
                : 'What went out. The return side fills in when the units are taken back.'
            }
          />
        </CardHeader>
        <CardContent>
          <ul className="flex flex-col divide-y divide-border">
            {rental.items.map((item) => (
              <ItemRow key={item.id} item={item} returned={returned} />
            ))}
          </ul>
        </CardContent>
      </Card>

      <InspectionsCard rental={rental} />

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
            <SectionTitle
              icon={CalendarPlus}
              title="Extensions"
              description="Each time the due time was moved later."
            />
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
            <SectionTitle icon={FileSignature} title="Rental agreement" />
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
