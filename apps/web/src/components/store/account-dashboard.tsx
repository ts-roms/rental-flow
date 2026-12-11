'use client';

import type { PortalBookingSummary } from '@rentflow/types';
import { Button, Card, EmptyState, Skeleton, StatCard } from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import {
  CalendarClock,
  CalendarPlus,
  MessageCircleQuestion,
  PackageCheck,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { ErrorState } from '@/components/data-state';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import { portalKeys } from '@/lib/store-keys';
import { usePortal } from './account-shell';
import { BookingCards } from './booking-cards';
import { useStore } from './store-context';
import { PageHeading } from './store-ui';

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
      <PageHeading
        title={`Welcome, ${customer.firstName}`}
        description={`Your bookings with ${info.name} at a glance.`}
        action={
          <Button asChild>
            <Link href={href('/products')}>
              {info.onlineBooking ? 'Book something' : 'Browse products'}
            </Link>
          </Button>
        }
      />

      {dashboard.isPending ? (
        <div role="status" aria-label="Loading your overview" className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-3 min-[28rem]:grid-cols-2 xl:grid-cols-4">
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
          <div className="grid grid-cols-1 gap-3 min-[28rem]:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Upcoming"
              icon={<CalendarClock />}
              value={dashboard.data.upcoming.length.toLocaleString()}
            />
            <StatCard
              label="Out now"
              icon={<PackageCheck />}
              tone="success"
              value={dashboard.data.active.length.toLocaleString()}
            />
            <StatCard
              label="To pay"
              icon={<Wallet />}
              tone="warning"
              value={
                <span className="break-all text-xl sm:text-2xl">
                  {formatMoney(dashboard.data.totalOutstanding, dashboard.data.currency)}
                </span>
              }
              detail="Across all your bookings"
            />
            <StatCard
              label="Open requests"
              icon={<MessageCircleQuestion />}
              tone="accent"
              value={dashboard.data.openRequests.toLocaleString()}
              detail={
                dashboard.data.openRequests > 0 ? (
                  <TextLink href={href('/account/requests')}>See them</TextLink>
                ) : undefined
              }
            />
          </div>

          {dashboard.data.active.length > 0 && (
            <section aria-label="Out now" className="flex flex-col gap-3">
              <h2 className="text-lg font-bold tracking-tight">Out now</h2>
              <Card className="overflow-hidden rounded-2xl">
                <BookingCards bookings={dashboard.data.active} hrefOf={hrefOf} />
              </Card>
            </section>
          )}

          <section aria-label="Upcoming" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold tracking-tight">Upcoming</h2>
              <TextLink href={href('/account/bookings')} className="text-sm">
                All bookings
              </TextLink>
            </div>
            {dashboard.data.upcoming.length === 0 ? (
              <Card className="rounded-2xl">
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
              </Card>
            ) : (
              <Card className="overflow-hidden rounded-2xl">
                <BookingCards bookings={dashboard.data.upcoming} hrefOf={hrefOf} />
              </Card>
            )}
          </section>
        </>
      )}
    </>
  );
}
