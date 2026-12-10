'use client';

import type { PortalBookingSummary } from '@rentflow/types';
import { Button, Card, CardHeader, CardTitle, EmptyState, Skeleton, StatCard } from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { CalendarPlus } from 'lucide-react';
import Link from 'next/link';
import { ErrorState } from '@/components/data-state';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import { portalKeys } from '@/lib/store-keys';
import { usePortal } from './account-shell';
import { BookingCards } from './booking-cards';
import { useStore } from './store-context';

export function AccountDashboard() {
  const { slug, info, href } = useStore();
  const { customer } = usePortal();
  const dashboard = useQuery({
    queryKey: portalKeys.dashboard(slug),
    queryFn: ({ signal }) => api.portal(slug).dashboard({ signal }),
  });
  const hrefOf = (booking: PortalBookingSummary) => href(`/account/bookings/${booking.id}`);

  return (
    <>
      <h1 className="text-xl font-semibold tracking-tight">Welcome, {customer.firstName}</h1>

      {dashboard.isPending ? (
        <div role="status" aria-label="Loading your overview" className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton key={index} className="h-24 w-full" />
            ))}
          </div>
          <Skeleton className="h-40 w-full" />
        </div>
      ) : dashboard.isError ? (
        <Card>
          <ErrorState
            subject="your overview"
            error={dashboard.error}
            onRetry={() => void dashboard.refetch()}
            retrying={dashboard.isFetching}
          />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Upcoming" value={dashboard.data.upcoming.length.toLocaleString()} />
            <StatCard label="Out now" value={dashboard.data.active.length.toLocaleString()} />
            <StatCard
              label="To pay"
              value={
                <span className="break-all text-xl sm:text-2xl">
                  {formatMoney(dashboard.data.totalOutstanding, dashboard.data.currency)}
                </span>
              }
              detail="Across all your bookings"
            />
            <StatCard
              label="Open requests"
              value={dashboard.data.openRequests.toLocaleString()}
              detail={
                dashboard.data.openRequests > 0 ? (
                  <TextLink href={href('/account/requests')}>See them</TextLink>
                ) : undefined
              }
            />
          </div>

          {dashboard.data.active.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Out now</CardTitle>
              </CardHeader>
              <BookingCards bookings={dashboard.data.active} hrefOf={hrefOf} />
            </Card>
          )}

          <Card>
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
              <CardTitle>Upcoming</CardTitle>
              <TextLink href={href('/account/bookings')} className="text-sm">
                All bookings
              </TextLink>
            </CardHeader>
            {dashboard.data.upcoming.length === 0 ? (
              <EmptyState
                icon={<CalendarPlus />}
                title="Nothing coming up"
                description={
                  info.onlineBooking
                    ? 'When you book something, it shows here.'
                    : `Bookings ${info.name} makes for you show here.`
                }
                action={
                  <Button asChild>
                    <Link href={href('/products')}>Browse products</Link>
                  </Button>
                }
              />
            ) : (
              <BookingCards bookings={dashboard.data.upcoming} hrefOf={hrefOf} />
            )}
          </Card>
        </>
      )}
    </>
  );
}
