'use client';

import type { ProductDetail } from '@rentflow/types';
import { Card, CardContent } from '@rentflow/ui';
import { ScrollText } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { IconCardHeader } from '@/components/icon-card-header';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { Detail, DetailList } from '@/components/detail-list';
import { describeRules } from '@/components/pricing/labels';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useSession } from '@/lib/auth';
import { queryKeys } from '@/lib/query-keys';

/** The rental rules in effect for the product, after its own, its category's, and the business default. */
export function RentalRulesCard({ product }: { product: ProductDetail }) {
  const currency = useSession().tenant?.currency ?? '';
  const rules = useQuery({
    queryKey: queryKeys.pricing.effectiveRules(product.id),
    queryFn: ({ signal }) => api.rentalRules.effective(product.id, { signal }),
  });

  return (
    <Card>
      <IconCardHeader
        icon={ScrollText}
        title="Rental rules"
        description={
          <>
            The rules in effect for this product, from its own rules, its category&apos;s, and the
            business default. Change them under{' '}
            <TextLink href="/app/rental-rules">Rental rules</TextLink>.
          </>
        }
      />
      {rules.data ? (
        <CardContent>
          <DetailList>
            {describeRules(rules.data, currency, { complete: true }).map((fact) => (
              <Detail key={fact.label} label={fact.label}>
                {fact.value}
              </Detail>
            ))}
          </DetailList>
        </CardContent>
      ) : rules.isPending ? (
        <RowsSkeleton label="Loading the rental rules" rows={4} />
      ) : (
        <ErrorState
          subject="the rental rules"
          error={rules.error}
          onRetry={() => void rules.refetch()}
          retrying={rules.isFetching}
        />
      )}
    </Card>
  );
}
