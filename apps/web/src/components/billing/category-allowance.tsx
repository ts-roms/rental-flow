'use client';

import type { BusinessTypeAllowance } from '@rentflow/types';
import { Alert } from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatMoney } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';

/** Main categories in use, of how many the business may have, and what one more costs. */
export function useCategoryAllowance({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.catalog.businessTypeAllowance,
    queryFn: ({ signal }) => api.categories.businessTypeAllowance({ signal }),
    enabled,
  });
}

/** "₱299.00 a month" for one extra category, or null when extras are not sold. */
export function extraCategoryPriceLabel(allowance: BusinessTypeAllowance): string | null {
  if (allowance.extraPrice === null) return null;
  return `${formatMoney(allowance.extraPrice, allowance.currency)} a ${allowance.interval === 'ANNUAL' ? 'year' : 'month'}`;
}

/**
 * Says how many main categories are used and, when none are left, how to get
 * more. Shown, not enforced: the API refuses a category past the limit.
 * Nothing is shown on a plan without a limit.
 */
export function CategoryAllowanceNotice({ className }: { className?: string }) {
  const { can, session } = useAuth();
  const allowance = useCategoryAllowance();
  const data = allowance.data;
  if (!data || data.limit === null) return null;
  const full = data.used >= data.limit;
  const price = extraCategoryPriceLabel(data);
  const onPremises = session?.deployment.mode === 'onprem';
  return (
    <Alert variant={full ? 'warning' : 'info'} className={className}>
      {data.used} of {data.limit} main {data.limit === 1 ? 'category' : 'categories'} used.
      Subcategories are not counted.{' '}
      {full &&
        (onPremises ? (
          'Your licence sets this limit; ask your supplier for a larger one to add another.'
        ) : can('billing.read') ? (
          <>
            To add another, <TextLink href="/app/billing#plans">upgrade your plan</TextLink>
            {price && (
              <>
                {' '}
                or <TextLink href="/app/billing#extra-categories">
                  add an extra category
                </TextLink>{' '}
                for {price} each
              </>
            )}
            .
          </>
        ) : (
          'To add another, ask the owner to upgrade the plan or add an extra category in Billing.'
        ))}
    </Alert>
  );
}
