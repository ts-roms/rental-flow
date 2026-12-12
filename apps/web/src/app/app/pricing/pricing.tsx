'use client';

import { Card, cn, tabClasses, tabListClasses } from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { Calculator, PlusCircle, SlidersHorizontal, Ticket, type LucideIcon } from 'lucide-react';
import { useUrlView } from '@/components/list/use-url-view';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { PlanNotice, useFeature } from '@/components/plan-feature';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { queryKeys } from '@/lib/query-keys';
import { parseChoice } from '@/lib/url-state';
import { AddOnsTab } from './add-ons-tab';
import { DiscountCodesTab } from './discount-codes-tab';
import { QuoteTab } from './quote-tab';
import { RulesTab } from './rules-tab';

const TABS = ['quote', 'rules', 'add-ons', 'discount-codes'] as const;
type Tab = (typeof TABS)[number];
const TAB_LABELS: Record<Tab, string> = {
  quote: 'Quote',
  rules: 'Rules',
  'add-ons': 'Add-ons and fees',
  'discount-codes': 'Discount codes',
};

const TAB_ICONS: Record<Tab, LucideIcon> = {
  quote: Calculator,
  rules: SlidersHorizontal,
  'add-ons': PlusCircle,
  'discount-codes': Ticket,
};

/** How many of each list there are, from the same requests the tabs make. */
function useTabCounts(canManage: boolean): Partial<Record<Tab, number>> {
  const rules = useQuery({
    queryKey: queryKeys.pricing.rules({}),
    queryFn: ({ signal }) => api.pricing.rules.list({}, { signal }),
  });
  const addOns = useQuery({
    queryKey: queryKeys.pricing.addOns({}),
    queryFn: ({ signal }) => api.pricing.addOns.list({}, { signal }),
  });
  const codes = useQuery({
    queryKey: queryKeys.pricing.discountCodes,
    queryFn: ({ signal }) => api.pricing.discountCodes.list({ signal }),
    enabled: canManage,
  });
  return {
    rules: rules.data?.length,
    'add-ons': addOns.data?.length,
    'discount-codes': canManage ? codes.data?.length : undefined,
  };
}

export function Pricing() {
  const { can } = useAuth();
  const { params, show } = useUrlView();
  const canManage = can('pricing.manage');
  // Pricing rules and discount codes are a plan feature; rates and add-ons are not.
  const rulesInPlan = useFeature('pricing_rules');
  // Discount codes are for the people who manage prices; nobody else is shown or sent them.
  const tabs = TABS.filter((value) => value !== 'discount-codes' || canManage);
  const tab = parseChoice(params.get('tab'), tabs) ?? 'quote';
  const counts = useTabCounts(canManage);

  return (
    <>
      <PageHeader
        title="Pricing"
        description="Work out what a rental costs, and set the rules, extras, and discount codes that shape the price. Rates are set on each product."
      />
      <RequirePermission permission="pricing.manage">
        <Card>
          <div role="tablist" aria-label="Pricing views" className={`${tabListClasses} px-4 pt-3`}>
            {tabs.map((value) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={tab === value}
                onClick={() => show({ tab: value === 'quote' ? undefined : value })}
                className={cn(tabClasses(tab === value), 'inline-flex items-center gap-2')}
              >
                {(() => {
                  const Icon = TAB_ICONS[value];
                  return <Icon aria-hidden="true" className="size-4" />;
                })()}
                {TAB_LABELS[value]}
                {counts[value] !== undefined && (
                  <span
                    className={cn(
                      'rounded-full px-1.5 text-xs font-semibold tabular-nums',
                      tab === value
                        ? 'bg-primary/10 text-primary'
                        : 'bg-muted text-muted-foreground',
                    )}
                  >
                    {counts[value]}
                  </span>
                )}
              </button>
            ))}
          </div>
          <div role="tabpanel" aria-label={TAB_LABELS[tab]}>
            {tab === 'quote' && <QuoteTab />}
            {(tab === 'rules' || tab === 'discount-codes') && !rulesInPlan && (
              <PlanNotice feature="pricing_rules">
                Prices come from each product&apos;s rates alone. Rules and codes already set up are
                kept, but not applied.
              </PlanNotice>
            )}
            {tab === 'rules' && <RulesTab canManage={canManage && rulesInPlan} />}
            {tab === 'add-ons' && <AddOnsTab canManage={canManage} />}
            {tab === 'discount-codes' && <DiscountCodesTab canAdd={rulesInPlan} />}
          </div>
        </Card>
      </RequirePermission>
    </>
  );
}
