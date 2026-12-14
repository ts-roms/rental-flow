'use client';

import type { ResourceDetail, ResourceStatus, ScheduleWindow } from '@rentflow/types';
import { Button, Card, CardContent, Spinner, useToast } from '@rentflow/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarClock,
  CalendarDays,
  Clock,
  FileText,
  MapPin,
  Package,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { ConfirmAction } from '@/components/catalog/confirm-action';
import { RESOURCE_STATUS, StatusBadge } from '@/components/catalog/labels';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { IconCardHeader } from '@/components/icon-card-header';
import { ResourceForm } from '@/components/inventory/resource-form';
import { UnitMaintenanceCard } from '@/components/maintenance/unit-history-card';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';
import { ScheduleEditor } from './schedule-editor';

const PARENTS = [{ href: '/app/resources', label: 'Resources' }];

const STATUS_ACTIONS: Record<ResourceStatus, { label: string; done: string }> = {
  ACTIVE: { label: 'Make active', done: 'Resource is active' },
  MAINTENANCE: { label: 'Put in maintenance', done: 'Resource is in maintenance' },
  INACTIVE: { label: 'Make inactive', done: 'Resource is inactive' },
};

/** 0 = Monday … 6 = Sunday, as the API numbers them. */
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const TICKS = [0, 6, 12, 18, 24];

const minutesOf = (clock: string) => {
  const [hours = 0, minutes = 0] = clock.split(':').map(Number);
  return hours * 60 + minutes;
};

/** "92 h", or "92 h 30 min". */
function hoursWords(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/** One fact about the resource at the top of its page. */
function Fact({
  icon: Icon,
  label,
  note,
  children,
}: {
  icon: LucideIcon;
  label: string;
  note?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-border bg-card p-4">
      <span
        aria-hidden="true"
        className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"
      >
        <Icon className="size-5" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-xs text-muted-foreground">{label}</span>
        <div className="font-semibold">{children}</div>
        {note && <span className="text-xs text-muted-foreground">{note}</span>}
      </div>
    </div>
  );
}

/** The saved weekly hours drawn on a 24-hour scale, one row per day. */
function WeekCard({ schedule }: { schedule: readonly ScheduleWindow[] }) {
  return (
    <Card>
      <IconCardHeader
        icon={CalendarDays}
        title="Week at a glance"
        description={
          schedule.length === 0
            ? 'No hours of its own: it can be booked during the business hours.'
            : 'The saved hours, in the branch’s local time.'
        }
      />
      {schedule.length > 0 && (
        <CardContent>
          <div className="flex flex-col gap-2">
            <div
              aria-hidden="true"
              className="ml-10 flex justify-between text-[0.65rem] text-muted-foreground"
            >
              {TICKS.map((tick) => (
                <span key={tick}>{String(tick).padStart(2, '0')}</span>
              ))}
            </div>
            <ul className="flex flex-col gap-2">
              {DAYS.map((day, index) => {
                const windows = schedule
                  .filter((window) => window.dayOfWeek === index)
                  .sort((a, b) => minutesOf(a.opens) - minutesOf(b.opens));
                const words =
                  windows.length === 0
                    ? 'closed'
                    : windows.map((window) => `${window.opens} to ${window.closes}`).join(', ');
                return (
                  <li key={day} className="flex items-center gap-2">
                    <span className="w-8 shrink-0 text-xs font-medium" aria-hidden="true">
                      {day}
                    </span>
                    <span className="sr-only">
                      {DAY_NAMES[index]}: {words}
                    </span>
                    <span
                      aria-hidden="true"
                      className="relative h-5 flex-1 overflow-hidden rounded-md bg-muted"
                    >
                      {TICKS.slice(1, -1).map((tick) => (
                        <span
                          key={tick}
                          className="absolute inset-y-0 w-px bg-border"
                          style={{ left: `${(tick / 24) * 100}%` }}
                        />
                      ))}
                      {windows.map((window) => {
                        const from = minutesOf(window.opens);
                        const to = minutesOf(window.closes);
                        return (
                          <span
                            key={window.opens}
                            title={`${window.opens}–${window.closes}, ${window.slotMinutes}-minute slots`}
                            className="absolute inset-y-0.5 rounded bg-primary/70"
                            style={{
                              left: `${(from / 1440) * 100}%`,
                              width: `${((to - from) / 1440) * 100}%`,
                            }}
                          />
                        );
                      })}
                      {windows.length === 0 && (
                        <span className="absolute inset-0 flex items-center justify-center text-[0.65rem] text-muted-foreground">
                          Closed
                        </span>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        </CardContent>
      )}
    </Card>
  );
}

function ResourceView({ resource }: { resource: ResourceDetail }) {
  const { can } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const canManage = can('inventory.manage');
  const [deleting, setDeleting] = useState<ResourceDetail | null>(null);
  const weeklyMinutes = resource.schedule.reduce(
    (sum, window) => sum + minutesOf(window.closes) - minutesOf(window.opens),
    0,
  );
  const openDays = new Set(resource.schedule.map((window) => window.dayOfWeek)).size;
  const slots = [...new Set(resource.schedule.map((window) => window.slotMinutes))];
  const slotWords = slots.length === 1 ? `${slots[0]} minutes` : `${slots.join(', ')} minutes`;

  const status = useMutation({
    mutationFn: (next: ResourceStatus) => api.resources.updateStatus(resource.id, { status: next }),
    onSuccess: async (saved, next) => {
      toast({ title: STATUS_ACTIONS[next].done, description: saved.name });
      queryClient.setQueryData(queryKeys.catalog.resource(saved.id), saved);
      await queryClient.invalidateQueries({ queryKey: queryKeys.catalog.all });
    },
    onError: (error) =>
      toast({
        variant: 'error',
        title: 'Could not change the status',
        description: errorMessage(error),
      }),
  });

  return (
    <>
      <PageHeader
        parents={PARENTS}
        title={resource.name}
        description={`${resource.code} · ${resource.branch.name}`}
        badge={<StatusBadge map={RESOURCE_STATUS} status={resource.status} />}
        actions={
          canManage && (
            <div className="flex flex-wrap gap-2">
              {(Object.keys(STATUS_ACTIONS) as ResourceStatus[])
                .filter((next) => next !== resource.status)
                .map((next) => (
                  <Button
                    key={next}
                    variant="outline"
                    disabled={status.isPending}
                    onClick={() => status.mutate(next)}
                  >
                    {status.isPending && status.variables === next && <Spinner />}
                    {STATUS_ACTIONS[next].label}
                  </Button>
                ))}
              <Button
                variant="outline"
                className="text-destructive"
                onClick={() => setDeleting(resource)}
              >
                Delete
              </Button>
            </div>
          )
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Fact icon={UsersRound} label="Capacity" note="People or bookings it takes at once.">
          {resource.capacity.toLocaleString()}
        </Fact>
        <Fact
          icon={Clock}
          label="Open each week"
          note={
            resource.schedule.length === 0
              ? 'Follows the business hours.'
              : `${openDays} ${openDays === 1 ? 'day' : 'days'}, in slots of ${slotWords}.`
          }
        >
          {resource.schedule.length === 0 ? 'Business hours' : hoursWords(weeklyMinutes)}
        </Fact>
        <Fact icon={MapPin} label="Branch">
          {resource.branch.name}
        </Fact>
        <Fact icon={Package} label="Booked as">
          {can('catalog.read') ? (
            <TextLink href={`/app/products/${resource.product.id}`}>
              {resource.product.name}
            </TextLink>
          ) : (
            resource.product.name
          )}
        </Fact>
      </div>

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
        <Card>
          <IconCardHeader
            icon={FileText}
            title="Details"
            description={`A resource of ${resource.product.name}.`}
          />
          <CardContent>
            <ResourceForm resource={resource} readOnly={!canManage} />
          </CardContent>
        </Card>
        <WeekCard schedule={resource.schedule} />
      </div>

      <Card>
        <IconCardHeader
          icon={CalendarClock}
          title="Weekly schedule"
          description="When this resource can be booked, and how long each slot is."
        />
        <CardContent>
          <ScheduleEditor resource={resource} canManage={canManage} />
        </CardContent>
      </Card>

      <UnitMaintenanceCard
        unit={{
          kind: 'RESOURCE',
          id: resource.id,
          label: resource.name,
          productName: resource.product.name,
          branchId: resource.branch.id,
          branchName: resource.branch.name,
        }}
      />

      <ConfirmAction
        target={deleting}
        onClose={() => setDeleting(null)}
        title="Delete this resource?"
        description={(target) =>
          `${target.name} (${target.code}) and its schedule will be deleted. To stop bookings without deleting it, make it inactive instead.`
        }
        confirmLabel="Delete resource"
        action={(target) => api.resources.remove(target.id)}
        success={(target) => ({ title: 'Resource deleted', description: target.name })}
        onSuccess={() => router.push('/app/resources')}
      />
    </>
  );
}

function ResourceLoader({ id }: { id: string }) {
  const resource = useQuery({
    queryKey: queryKeys.catalog.resource(id),
    queryFn: ({ signal }) => api.resources.get(id, { signal }),
  });
  // Data from an earlier load stays on screen if a background refresh fails.
  if (resource.data) return <ResourceView key={resource.data.id} resource={resource.data} />;
  return (
    <>
      <PageHeader parents={PARENTS} title="Resource" />
      <Card>
        {resource.isPending ? (
          <RowsSkeleton label="Loading the resource" rows={8} />
        ) : (
          <ErrorState
            subject="this resource"
            error={resource.error}
            onRetry={() => void resource.refetch()}
            retrying={resource.isFetching}
          />
        )}
      </Card>
    </>
  );
}

export function ResourceDetailPage({ id }: { id: string }) {
  return (
    <RequirePermission permission="inventory.read">
      <ResourceLoader id={id} />
    </RequirePermission>
  );
}
