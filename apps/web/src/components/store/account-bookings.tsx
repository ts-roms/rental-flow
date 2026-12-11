'use client';

import type { PortalBookingSummary } from '@rentflow/types';
import { Button, Card, EmptyState, RadioGroup } from '@rentflow/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { BookOpenCheck } from 'lucide-react';
import Link from 'next/link';
import { PagedList } from '@/components/list/paged-list';
import { useUrlView } from '@/components/list/use-url-view';
import { api } from '@/lib/api';
import { portalKeys } from '@/lib/store-keys';
import { parseChoice, parsePage } from '@/lib/url-state';
import { BookingCards } from './booking-cards';
import { useStore } from './store-context';
import { PageHeading } from './store-ui';

const PAGE_SIZE = 10;
const VIEWS = ['all', 'upcoming', 'active', 'past'] as const;
type View = (typeof VIEWS)[number];

const VIEW_OPTIONS: readonly { value: View; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'active', label: 'Out now' },
  { value: 'past', label: 'Past' },
];

const EMPTY: Record<View, string> = {
  all: 'You have no bookings yet',
  upcoming: 'Nothing coming up',
  active: 'Nothing is out right now',
  past: 'No past bookings',
};

export function AccountBookings() {
  const { slug, href } = useStore();
  const { params, show } = useUrlView();
  const view = parseChoice(params.get('view'), VIEWS) ?? 'all';
  const page = parsePage(params.get('page'));
  const urlView = (next: View) => (next === 'all' ? undefined : next);

  const query = { view, page };
  const bookings = useQuery({
    queryKey: portalKeys.bookings(slug, query),
    queryFn: ({ signal }) =>
      api.portal(slug).bookings.list({ ...query, pageSize: PAGE_SIZE }, { signal }),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeading title="Your bookings" />
      <RadioGroup
        legend="Which bookings to show"
        layout="segmented"
        options={VIEW_OPTIONS}
        value={view}
        onChange={(next) => show({ view: urlView(next) })}
      />
      <Card className="overflow-hidden rounded-2xl">
        <PagedList
          query={bookings}
          subject="your bookings"
          onPageChange={(next) => show({ view: urlView(view), page: next })}
          empty={
            <EmptyState
              icon={<BookOpenCheck />}
              title={EMPTY[view]}
              action={
                page > 1 ? (
                  <Button variant="outline" onClick={() => show({ view: urlView(view) })}>
                    Back to the first page
                  </Button>
                ) : (
                  <Button asChild>
                    <Link href={href('/products')}>Browse products</Link>
                  </Button>
                )
              }
            />
          }
        >
          {(items: PortalBookingSummary[], stale) => (
            <BookingCards
              bookings={items}
              stale={stale}
              hrefOf={(booking) => href(`/account/bookings/${booking.id}`)}
            />
          )}
        </PagedList>
      </Card>
    </>
  );
}
