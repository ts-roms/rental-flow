'use client';

import type { BillingOverview } from '@rentflow/types';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  Field,
  Input,
  useToast,
} from '@rentflow/ui';
import { MAX_EXTRA_CATEGORIES } from '@rentflow/validation';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import {
  extraCategoryPriceLabel,
  useCategoryAllowance,
} from '@/components/billing/category-allowance';
import { DemoPriceBadge, useDemoPrices } from '@/components/demo-price';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';
import { useBillingAction } from './use-billing-action';

/**
 * Buying main categories beyond what the plan includes. Shown only where that
 * means something: the plan has a limit, and extras are sold or already held.
 */
export function ExtraCategoriesCard({
  overview,
  canManage,
}: {
  overview: BillingOverview;
  canManage: boolean;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const demo = useDemoPrices();
  const allowance = useCategoryAllowance();
  const current = overview.subscription.extras.businessTypes;
  const [text, setText] = useState(String(current));
  const [confirming, setConfirming] = useState(false);
  useEffect(() => setText(String(current)), [current]);

  const change = useBillingAction(
    (count: number) => api.billing.setExtraCategories({ count }),
    (_, count) => {
      setConfirming(false);
      toast({
        title: 'Extra categories updated',
        description: count === 1 ? '1 extra category' : `${count} extra categories`,
      });
      void queryClient.invalidateQueries({ queryKey: queryKeys.catalog.businessTypeAllowance });
    },
  );

  const data = allowance.data;
  if (!data || data.limit === null || data.included === null) return null;
  const price = extraCategoryPriceLabel(data);
  if (price === null && current === 0) return null;

  const wanted = /^\d+$/.test(text.trim()) ? Number(text.trim()) : null;
  const problem =
    wanted === null
      ? 'Enter a whole number, zero or more'
      : wanted > MAX_EXTRA_CATEGORIES
        ? `At most ${MAX_EXTRA_CATEGORIES} extra categories`
        : wanted > current && price === null
          ? 'Extra categories are not sold at the moment. Upgrade your plan to add more.'
          : wanted < current && data.used > data.included + wanted
            ? `You have ${data.used} main categories in use. Archive or delete some first.`
            : undefined;
  const changed = wanted !== null && wanted !== current;
  const adding = wanted !== null && wanted > current;
  const trial = overview.subscription.status === 'TRIALING';
  const difference = wanted === null ? 0 : Math.abs(wanted - current);
  const several = difference === 1 ? '1 extra category' : `${difference} extra categories`;

  return (
    <Card id="extra-categories" className="scroll-mt-24">
      <CardHeader>
        <CardTitle>Extra categories</CardTitle>
        <CardDescription>
          Your plan includes {data.included} main {data.included === 1 ? 'category' : 'categories'}.
          Subcategories are free.{' '}
          {price ? (
            <>
              Each extra main category is {price}, before tax. {demo && <DemoPriceBadge />}
            </>
          ) : (
            'Extra categories are not sold at the moment.'
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <p className="text-sm">
          {data.used} of {data.limit} in use
          {current > 0 && ` (${data.included} with the plan, ${current} extra)`}.
        </p>
        {canManage ? (
          <form
            noValidate
            className="flex flex-wrap items-start gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (changed && !problem) setConfirming(true);
            }}
          >
            <Field
              label="Extra categories"
              error={changed || wanted === null ? problem : undefined}
              className="w-40"
            >
              {(props) => (
                <Input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={MAX_EXTRA_CATEGORIES}
                  step={1}
                  {...props}
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                />
              )}
            </Field>
            <Button type="submit" className="mt-6" disabled={!changed || Boolean(problem)}>
              Update
            </Button>
          </form>
        ) : (
          <Alert variant="info">Only someone who manages billing can change this.</Alert>
        )}
      </CardContent>
      <ConfirmDialog
        open={confirming}
        title={adding ? `Add ${several}?` : `Remove ${several}?`}
        description={
          adding
            ? trial
              ? `You can use ${difference === 1 ? 'it' : 'them'} at once. ${price} each will be on your first invoice when the trial ends.`
              : `You can use ${difference === 1 ? 'it' : 'them'} at once. An invoice is issued now for the rest of this billing period, and ${price} each is added to every invoice after that.`
            : 'This applies at once. Nothing already paid for this period is returned; your next invoice will be lower.'
        }
        confirmLabel={adding ? 'Add' : 'Remove'}
        pending={change.isPending}
        error={change.isError ? errorMessage(change.error) : undefined}
        onConfirm={() => wanted !== null && change.mutate(wanted)}
        onCancel={() => {
          setConfirming(false);
          change.reset();
        }}
      />
    </Card>
  );
}
