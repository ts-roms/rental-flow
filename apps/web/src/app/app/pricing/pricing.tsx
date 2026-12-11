'use client';

import { Card, tabClasses, tabListClasses } from '@rentflow/ui';
import { useUrlView } from '@/components/list/use-url-view';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { PlanNotice, useFeature } from '@/components/plan-feature';
import { useAuth } from '@/lib/auth';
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

export function Pricing() {
  const { can } = useAuth();
  const { params, show } = useUrlView();
  const canManage = can('pricing.manage');
  // Pricing rules and discount codes are a plan feature; rates and add-ons are not.
  const rulesInPlan = useFeature('pricing_rules');
  // Discount codes are for the people who manage prices; nobody else is shown or sent them.
  const tabs = TABS.filter((value) => value !== 'discount-codes' || canManage);
  const tab = parseChoice(params.get('tab'), tabs) ?? 'quote';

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
                className={tabClasses(tab === value)}
              >
                {TAB_LABELS[value]}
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
