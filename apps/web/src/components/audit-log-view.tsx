'use client';

import type { Paginated } from '@rentflow/sdk';
import type { AuditLogEntry } from '@rentflow/types';
import {
  Button,
  Card,
  Dialog,
  EmptyState,
  Input,
  Label,
  Pagination,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn,
} from '@rentflow/ui';
import { keepPreviousData, useQuery, type QueryKey } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  Banknote,
  Bell,
  Boxes,
  Building2,
  CalendarCheck,
  CalendarClock,
  FileSignature,
  FolderTree,
  History,
  MapPin,
  Package,
  Search,
  ShieldCheck,
  Sparkles,
  Store,
  Tag,
  UserRound,
  UsersRound,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Fragment, useId, useState, type FormEvent, type ReactNode } from 'react';
import { formatTime } from '@/components/bookings/time';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { TextLink } from '@/components/text-link';
import { formatDate, formatDateTime } from '@/lib/format';
import { parsePage, withQuery } from '@/lib/url-state';

const PAGE_SIZE = 20;
const ACTION_MAX_LENGTH = 80;

export interface AuditLogQuery {
  page: number;
  pageSize: number;
  action: string | undefined;
}

/** A shortcut that filters the log to one kind of action, such as "booking.". */
export interface AuditArea {
  label: string;
  prefix: string;
}

interface AuditLogViewProps<T extends AuditLogEntry> {
  queryKey: (query: AuditLogQuery) => QueryKey;
  fetchPage: (query: AuditLogQuery, init: { signal: AbortSignal }) => Promise<Paginated<T>>;
  /** Time zone the entries are shown in. Undefined means the viewer's own. */
  timezone: string | undefined;
  /** Adds a Tenant column. Returns what to show for an entry. */
  tenantOf?: (entry: T) => ReactNode;
  /** Shortcuts shown above the log. */
  areas?: readonly AuditArea[];
  /** Where the record an entry is about can be opened, if anywhere. */
  entityHref?: (entry: T) => string | undefined;
}

/** What the first part of an action or an entity type is called on screen. */
const NOUNS: Record<string, string> = {
  ai: 'Assistant',
  ai_recommendation: 'Assistant suggestion',
  bookable_resource: 'Resource',
  contract: 'Agreement',
  contract_template: 'Agreement wording',
  document_template: 'Agreement wording',
  rental_contract: 'Agreement',
  membership: 'Team member',
  member: 'Team member',
  rental_product: 'Product',
  rental_rule_set: 'Rental rules',
  storefront: 'Public site',
  store_image: 'Public site picture',
  tenant: 'Business',
  tenant_domain: 'Web address',
};

const ICONS: Record<string, LucideIcon> = {
  ai: Sparkles,
  asset: Boxes,
  availability: CalendarClock,
  billing: Banknote,
  booking: CalendarCheck,
  branch: MapPin,
  business: Building2,
  category: FolderTree,
  contract: FileSignature,
  contract_template: FileSignature,
  customer: UserRound,
  customer_request: UserRound,
  deposit: Banknote,
  holiday: CalendarClock,
  invitation: UsersRound,
  invoice: Banknote,
  maintenance: Wrench,
  member: UsersRound,
  notifications: Bell,
  payment: Banknote,
  plan: Tag,
  platform: ShieldCheck,
  pricing: Tag,
  product: Package,
  receipt: Banknote,
  refund: Banknote,
  rental: ArrowLeftRight,
  resource: CalendarClock,
  role: ShieldCheck,
  stock: Boxes,
  storefront: Store,
  subscription: Tag,
  tenant: Building2,
};

const sentence = (words: string) => {
  const spaced = words.replaceAll('_', ' ').replaceAll('.', ' ').trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
};

const nounOf = (key: string) => NOUNS[key] ?? sentence(key);

/** "booking.status_changed" reads "Booking status changed". */
function describe(action: string) {
  const dot = action.indexOf('.');
  if (dot < 0) return { area: action, words: sentence(action) };
  const area = action.slice(0, dot);
  return { area, words: `${nounOf(area)} ${action.slice(dot + 1).replaceAll('_', ' ')}` };
}

/** Record ids are time-ordered, so their end tells two of them apart and their start does not. */
const shortId = (id: string) => id.replaceAll('-', '').slice(-8);

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');

function ActionCell({ action }: { action: string }) {
  const { area, words } = describe(action);
  const Icon = ICONS[area] ?? History;
  return (
    <span className="flex items-start gap-2.5">
      <span
        aria-hidden="true"
        className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"
      >
        <Icon className="size-4" />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="font-medium">{words}</span>
        <code className="break-all text-[0.7rem] text-muted-foreground">{action}</code>
      </span>
    </span>
  );
}

function EntityCell<T extends AuditLogEntry>({
  entry,
  href,
}: {
  entry: T;
  href: string | undefined;
}) {
  const label = nounOf(entry.entityType);
  if (!entry.entityId) return <span>{label}</span>;
  const id = (
    <code className="text-xs text-muted-foreground" title={entry.entityId}>
      {shortId(entry.entityId)}
    </code>
  );
  return (
    <span className="flex flex-col">
      {href ? (
        <TextLink
          href={href}
          aria-label={`Open the ${label.toLowerCase()} ${shortId(entry.entityId)}`}
        >
          {label}
        </TextLink>
      ) : (
        <span>{label}</span>
      )}
      {id}
    </span>
  );
}

function ActorCell({ actor }: { actor: AuditLogEntry['actor'] }) {
  if (!actor) {
    return (
      <span className="flex items-center gap-2 text-muted-foreground">
        <span
          aria-hidden="true"
          className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-muted"
        >
          <ShieldCheck className="size-4" />
        </span>
        System
      </span>
    );
  }
  return (
    <span className="flex items-center gap-2">
      <span
        aria-hidden="true"
        className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold"
      >
        {initials(actor.name)}
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="font-medium">{actor.name}</span>
        <span className="break-all text-xs text-muted-foreground">{actor.email}</span>
      </span>
    </span>
  );
}

const hasDetails = (entry: AuditLogEntry) => Object.keys(entry.metadata ?? {}).length > 0;

function valueText(value: unknown) {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value, null, 2);
}

/** Groups the page's entries under the day they happened, newest first as served. */
function byDay<T extends AuditLogEntry>(items: readonly T[], timezone: string | undefined) {
  const days: { day: string; entries: T[] }[] = [];
  for (const entry of items) {
    const day = formatDate(entry.createdAt, timezone);
    const last = days.at(-1);
    if (last?.day === day) last.entries.push(entry);
    else days.push({ day, entries: [entry] });
  }
  return days;
}

/** A paged, filterable audit log. The business and the platform each supply their own source. */
export function AuditLogView<T extends AuditLogEntry>({
  queryKey,
  fetchPage,
  timezone,
  tenantOf,
  areas,
  entityHref,
}: AuditLogViewProps<T>) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const filterId = useId();
  const [viewing, setViewing] = useState<T | null>(null);

  const page = parsePage(searchParams.get('page'));
  const action = (searchParams.get('action') ?? '').trim().slice(0, ACTION_MAX_LENGTH);
  const query: AuditLogQuery = { page, pageSize: PAGE_SIZE, action: action || undefined };

  const log = useQuery({
    queryKey: queryKey(query),
    queryFn: ({ signal }) => fetchPage(query, { signal }),
    placeholderData: keepPreviousData,
  });

  /** The URL is the single source of truth, so the view can be bookmarked and shared. */
  function show(next: { page: number; action: string }) {
    router.push(withQuery(pathname, { action: next.action, page: next.page }));
  }

  function onFilter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get('action');
    show({ page: 1, action: typeof value === 'string' ? value.trim() : '' });
  }

  const columns = 5 + (tenantOf ? 1 : 0);
  const detailsButton = (entry: T) =>
    hasDetails(entry) ? (
      <Button
        variant="outline"
        size="sm"
        aria-label={`Details of ${describe(entry.action).words.toLowerCase()} at ${formatDateTime(entry.createdAt, timezone)}`}
        onClick={() => setViewing(entry)}
      >
        Details
      </Button>
    ) : null;

  return (
    <Card>
      <div className="flex flex-col gap-4 border-b border-border p-5">
        <form
          // Remounting on a new filter keeps the box in step with back/forward navigation.
          key={action}
          onSubmit={onFilter}
          role="search"
          className="flex flex-wrap items-end gap-3"
        >
          <div className="flex min-w-0 flex-1 flex-col gap-1.5 sm:max-w-xs">
            <Label htmlFor={filterId}>Action</Label>
            <Input
              id={filterId}
              name="action"
              defaultValue={action}
              maxLength={ACTION_MAX_LENGTH}
              placeholder="For example member.removed"
              autoComplete="off"
            />
          </div>
          <Button type="submit" variant="outline">
            <Search aria-hidden="true" />
            Filter
          </Button>
          {action && (
            <Button variant="ghost" onClick={() => show({ page: 1, action: '' })}>
              Clear
            </Button>
          )}
        </form>
        {areas && areas.length > 0 && (
          <div role="group" aria-label="Show one kind of change" className="flex flex-wrap gap-2">
            {[{ label: 'Everything', prefix: '' }, ...areas].map((area) => {
              const pressed = action === area.prefix;
              const Icon = ICONS[area.prefix.replace(/\.$/, '')] ?? History;
              return (
                <button
                  key={area.label}
                  type="button"
                  aria-pressed={pressed}
                  onClick={() => show({ page: 1, action: area.prefix })}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    pressed
                      ? 'border-primary bg-primary/10 font-medium text-primary'
                      : 'border-border text-muted-foreground hover:border-primary/50 hover:text-foreground',
                  )}
                >
                  <Icon aria-hidden="true" className="size-3.5" />
                  {area.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {log.isPending ? (
        <RowsSkeleton label="Loading the audit log" rows={8} />
      ) : log.isError ? (
        <ErrorState
          subject="the audit log"
          error={log.error}
          onRetry={() => void log.refetch()}
          retrying={log.isFetching}
        />
      ) : log.data.items.length === 0 ? (
        <EmptyState
          icon={<History />}
          title={action ? 'No entries match this filter' : 'Nothing has been recorded yet'}
          description={
            action
              ? 'Try a different action, or clear the filter.'
              : 'Changes will appear here as they happen.'
          }
          action={
            page > 1 && (
              <Button variant="outline" onClick={() => show({ page: 1, action })}>
                Back to the first page
              </Button>
            )
          }
        />
      ) : (
        <>
          {/* Phones get one block per entry instead of a wide table. */}
          <ol
            aria-busy={log.isPlaceholderData}
            className={cn('flex flex-col sm:hidden', log.isPlaceholderData && 'opacity-60')}
          >
            {byDay(log.data.items, timezone).map(({ day, entries }) => (
              <li key={day}>
                <h3 className="bg-muted/60 px-5 py-2 text-xs font-medium text-muted-foreground">
                  {day}
                </h3>
                <ul className="divide-y divide-border">
                  {entries.map((entry) => (
                    <li key={entry.id} className="flex flex-col gap-3 px-5 py-4">
                      <div className="flex items-start justify-between gap-3">
                        <ActionCell action={entry.action} />
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {formatTime(entry.createdAt, timezone)}
                        </span>
                      </div>
                      {tenantOf && <div className="text-sm">{tenantOf(entry)}</div>}
                      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
                        <ActorCell actor={entry.actor} />
                        <EntityCell entry={entry} href={entityHref?.(entry)} />
                      </div>
                      {hasDetails(entry) && <div>{detailsButton(entry)}</div>}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>

          <div className="hidden sm:block">
            <Table aria-busy={log.isPlaceholderData}>
              <TableHeader>
                <TableRow>
                  <TableHead>Time</TableHead>
                  {tenantOf && <TableHead>Tenant</TableHead>}
                  <TableHead>What happened</TableHead>
                  <TableHead>Record</TableHead>
                  <TableHead>By</TableHead>
                  <TableHead className="text-right">
                    <span className="sr-only">Details</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className={log.isPlaceholderData ? 'opacity-60' : undefined}>
                {byDay(log.data.items, timezone).map(({ day, entries }) => (
                  <Fragment key={day}>
                    <TableRow className="bg-muted/60 hover:bg-muted/60">
                      <TableCell
                        colSpan={columns}
                        className="py-2 text-xs font-medium text-muted-foreground"
                      >
                        {day}
                      </TableCell>
                    </TableRow>
                    {entries.map((entry) => (
                      <TableRow key={entry.id}>
                        <TableCell className="whitespace-nowrap align-top tabular-nums">
                          <span className="flex flex-col">
                            <span>{formatTime(entry.createdAt, timezone)}</span>
                            {entry.ip && (
                              <span className="text-xs text-muted-foreground" title="IP address">
                                {entry.ip}
                              </span>
                            )}
                          </span>
                        </TableCell>
                        {tenantOf && <TableCell className="align-top">{tenantOf(entry)}</TableCell>}
                        <TableCell className="min-w-56 align-top">
                          <ActionCell action={entry.action} />
                        </TableCell>
                        <TableCell className="whitespace-nowrap align-top">
                          <EntityCell entry={entry} href={entityHref?.(entry)} />
                        </TableCell>
                        <TableCell className="min-w-48 align-top">
                          <ActorCell actor={entry.actor} />
                        </TableCell>
                        <TableCell className="text-right align-top">
                          {detailsButton(entry)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </Fragment>
                ))}
              </TableBody>
            </Table>
          </div>
          <Pagination
            className="border-t border-border p-4"
            page={log.data.pagination.page}
            totalPages={log.data.pagination.totalPages}
            total={log.data.pagination.total}
            disabled={log.isPlaceholderData}
            onPageChange={(next) => show({ page: next, action })}
          />
        </>
      )}

      <Dialog
        open={viewing !== null}
        onClose={() => setViewing(null)}
        title={viewing ? describe(viewing.action).words : ''}
        description={
          viewing
            ? `${formatDateTime(viewing.createdAt, timezone)} · ${viewing.actor?.name ?? 'System'}${viewing.ip ? ` · ${viewing.ip}` : ''}`
            : undefined
        }
      >
        {viewing && (
          <dl className="flex flex-col divide-y divide-border rounded-lg border border-border">
            {Object.entries(viewing.metadata).map(([key, value]) => (
              <div key={key} className="flex flex-col gap-1 px-4 py-2.5 sm:flex-row sm:gap-4">
                <dt className="shrink-0 text-sm text-muted-foreground sm:w-40">
                  {sentence(key.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase())}
                </dt>
                <dd className="min-w-0 whitespace-pre-wrap break-words font-mono text-xs leading-relaxed">
                  {valueText(value)}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </Dialog>
    </Card>
  );
}
