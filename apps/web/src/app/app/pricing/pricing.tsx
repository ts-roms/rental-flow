'use client';

import { Card } from '@rentflow/ui';
import { useUrlView } from '@/components/list/use-url-view';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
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
  // Discount codes are for the people who manage prices; nobody else is shown or sent them.
  const tabs = TABS.filter((value) => value !== 'discount-codes' || canManage);
  const tab = parseChoice(params.get('tab'), tabs) ?? 'quote';

  return (
    <>
      <PageHeader
        title="Pricing"
        description="Work out what a rental costs, and set the rules, extras, and discount codes that shape the price. Rates are set on each product."
      />
      <RequirePermission permission="pricing.read">
        <Card>
          <div
            role="tablist"
            aria-label="Pricing views"
            className="flex gap-1 overflow-x-auto border-b border-border px-4 pt-3"
          >
            {tabs.map((value) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={tab === value}
                onClick={() => show({ tab: value === 'quote' ? undefined : value })}
                className={`-mb-px whitespace-nowrap rounded-t-md border-b-2 px-3 py-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  tab === value
                    ? 'border-primary text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                }`}
              >
                {TAB_LABELS[value]}
              </button>
            ))}
          </div>
          <div role="tabpanel" aria-label={TAB_LABELS[tab]}>
            {tab === 'quote' && <QuoteTab />}
            {tab === 'rules' && <RulesTab canManage={canManage} />}
            {tab === 'add-ons' && <AddOnsTab canManage={canManage} />}
            {tab === 'discount-codes' && <DiscountCodesTab />}
          </div>
        </Card>
      </RequirePermission>
    </>
  );
}
