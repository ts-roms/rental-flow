'use client';

import type { PricingRuleInfo, PricingRuleType } from '@rentflow/types';
import {
  Button,
  Dialog,
  EmptyState,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  CalendarDays,
  Hourglass,
  Moon,
  PartyPopper,
  Percent,
  Plus,
  Sun,
  TrendingUp,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import { ConfirmAction } from '@/components/catalog/confirm-action';
import {
  formatSignedPercent,
  RULE_TYPE_LABELS,
  ruleWhen,
  scopeLabel,
} from '@/components/pricing/labels';
import { ActiveBadge, ListSection, RowActions, RowTile } from '@/components/pricing/list-section';
import { PricingRuleForm } from '@/components/pricing/pricing-rule-form';
import { api } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';

type Panel = { mode: 'create' } | { mode: 'edit'; rule: PricingRuleInfo };

const RULE_ICONS: Record<PricingRuleType, LucideIcon> = {
  PEAK: TrendingUp,
  OFF_PEAK: Moon,
  WEEKEND: CalendarDays,
  HOLIDAY: PartyPopper,
  SEASONAL: Sun,
  CUSTOMER: Users,
  LONG_TERM: Hourglass,
};

/** The price change as a chip: amber when it adds, green when it takes off. */
function PriceChange({ percent }: { percent: string }) {
  // For colour only; the text is the exact decimal the API sent.
  const sign = Math.sign(Number(percent));
  const Icon = sign < 0 ? ArrowDown : ArrowUp;
  return (
    <span
      className={
        sign === 0
          ? 'inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-xs font-semibold tabular-nums'
          : `inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${sign < 0 ? 'bg-success/15 text-success' : 'bg-warning/15 text-warning'}`
      }
    >
      {sign !== 0 && <Icon aria-hidden="true" className="size-3" />}
      {formatSignedPercent(percent)}
    </span>
  );
}

/** Rules that raise or lower the price at certain times, for certain customers, or for long rentals. */
export function RulesTab({ canManage }: { canManage: boolean }) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const [deleting, setDeleting] = useState<PricingRuleInfo | null>(null);
  const rules = useQuery({
    queryKey: queryKeys.pricing.rules({}),
    queryFn: ({ signal }) => api.pricing.rules.list({}, { signal }),
  });

  return (
    <>
      <ListSection
        query={rules}
        subject="the pricing rules"
        description="Rules change the price set by a product's rates: more at busy times, less at quiet ones, and discounts for customer groups or long rentals."
        action={
          canManage && (
            <Button onClick={() => setPanel({ mode: 'create' })}>
              <Plus aria-hidden="true" />
              Add rule
            </Button>
          )
        }
        empty={
          <EmptyState
            icon={<Percent />}
            title="No pricing rules yet"
            description="Without rules, every rental is charged at the product's rates."
          />
        }
      >
        {(items) => (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Kind</TableHead>
                <TableHead>Applies to</TableHead>
                <TableHead>When</TableHead>
                <TableHead className="text-right">Price change</TableHead>
                <TableHead className="text-right">Priority</TableHead>
                <TableHead>Status</TableHead>
                {canManage && <TableHead className="text-right">Actions</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((rule) => (
                <TableRow key={rule.id} className={rule.isActive ? undefined : 'opacity-60'}>
                  <TableCell>
                    <span className="flex items-center gap-3">
                      <RowTile tone="bg-primary/10 text-primary">
                        {(() => {
                          const Icon = RULE_ICONS[rule.type];
                          return <Icon />;
                        })()}
                      </RowTile>
                      <span className="font-medium">{rule.name}</span>
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{RULE_TYPE_LABELS[rule.type]}</TableCell>
                  <TableCell>
                    {scopeLabel(rule, 'Every product')}
                    <span className="block text-xs text-muted-foreground">
                      {rule.branch ? rule.branch.name : 'All branches'}
                    </span>
                  </TableCell>
                  <TableCell className="min-w-48 text-muted-foreground">{ruleWhen(rule)}</TableCell>
                  <TableCell className="whitespace-nowrap text-right">
                    <PriceChange percent={rule.adjustmentPercent} />
                  </TableCell>
                  <TableCell className="text-right">
                    <span className="inline-flex min-w-7 justify-center rounded-md border border-border px-1.5 py-0.5 text-xs font-medium tabular-nums">
                      {rule.priority}
                    </span>
                  </TableCell>
                  <TableCell>
                    <ActiveBadge active={rule.isActive} />
                  </TableCell>
                  {canManage && (
                    <TableCell>
                      <RowActions
                        name={rule.name}
                        onEdit={() => setPanel({ mode: 'edit', rule })}
                        onDelete={() => setDeleting(rule)}
                      />
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </ListSection>

      <Dialog
        open={panel !== null}
        onClose={() => setPanel(null)}
        size="lg"
        title={panel?.mode === 'edit' ? `Edit ${panel.rule.name}` : 'Add pricing rule'}
      >
        {panel && (
          <PricingRuleForm
            rule={panel.mode === 'edit' ? panel.rule : undefined}
            onDone={() => setPanel(null)}
          />
        )}
      </Dialog>
      <ConfirmAction
        target={deleting}
        onClose={() => setDeleting(null)}
        title="Delete this pricing rule?"
        description={(rule) =>
          `${rule.name} will stop changing prices. Bookings that were already confirmed keep the price they were given.`
        }
        confirmLabel="Delete rule"
        action={(rule) => api.pricing.rules.remove(rule.id)}
        success={(rule) => ({ title: 'Pricing rule deleted', description: rule.name })}
      />
    </>
  );
}
