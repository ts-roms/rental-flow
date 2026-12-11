'use client';

import type { RentalRuleSetInfo } from '@rentflow/types';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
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
import { Layers, Plus } from 'lucide-react';
import { useState } from 'react';
import { ConfirmAction } from '@/components/catalog/confirm-action';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { PageHeader } from '@/components/page-header';
import { describeRules, scopeLabel } from '@/components/pricing/labels';
import { RowActions } from '@/components/pricing/list-section';
import { RentalRulesForm } from '@/components/pricing/rental-rules-form';
import { RequirePermission } from '@/components/require-permission';
import { api } from '@/lib/api';
import { useAuth, useSession } from '@/lib/auth';
import { queryKeys } from '@/lib/query-keys';
import { BlackoutsCard } from './blackouts-card';

type Panel = { mode: 'create' } | { mode: 'edit'; ruleSet: RentalRuleSetInfo };

const isDefault = (set: RentalRuleSetInfo) => set.category === null && set.product === null;

function Overrides({
  ruleSets,
  canManage,
}: {
  ruleSets: readonly RentalRuleSetInfo[];
  canManage: boolean;
}) {
  const currency = useSession().tenant?.currency ?? '';
  const [panel, setPanel] = useState<Panel | null>(null);
  const [removing, setRemoving] = useState<RentalRuleSetInfo | null>(null);
  const overrides = ruleSets.filter((set) => !isDefault(set));

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <CardTitle>Rules for one category or product</CardTitle>
          <CardDescription>
            Where a category or product needs something different. A product&apos;s rules come
            first, then its category&apos;s, then the business default.
          </CardDescription>
        </div>
        {canManage && (
          <Button variant="outline" size="sm" onClick={() => setPanel({ mode: 'create' })}>
            <Plus aria-hidden="true" />
            Add rules
          </Button>
        )}
      </CardHeader>
      {overrides.length === 0 ? (
        <EmptyState
          icon={<Layers />}
          title="Everything follows the business default"
          description="Add rules for a category or product that needs its own, such as a longer shortest rental or a deposit."
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Applies to</TableHead>
              <TableHead>What differs</TableHead>
              {canManage && <TableHead className="text-right">Actions</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {overrides.map((set) => {
              const facts = describeRules(set.values, currency);
              return (
                <TableRow key={set.id}>
                  <TableCell className="whitespace-nowrap font-medium">{scopeLabel(set)}</TableCell>
                  <TableCell className="min-w-64 text-muted-foreground">
                    {facts.length === 0
                      ? 'Nothing: it follows the general rules.'
                      : facts.map((fact) => `${fact.label}: ${fact.value}`).join(' · ')}
                  </TableCell>
                  {canManage && (
                    <TableCell>
                      <RowActions
                        name={`rules for ${scopeLabel(set)}`}
                        deleteLabel="Remove"
                        onEdit={() => setPanel({ mode: 'edit', ruleSet: set })}
                        onDelete={() => setRemoving(set)}
                      />
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      <Dialog
        open={panel !== null}
        onClose={() => setPanel(null)}
        size="lg"
        title={
          panel?.mode === 'edit'
            ? `Rules for ${scopeLabel(panel.ruleSet)}`
            : 'Add rules for a category or product'
        }
      >
        {panel && (
          <RentalRulesForm
            mode="override"
            ruleSet={panel.mode === 'edit' ? panel.ruleSet : undefined}
            existing={ruleSets}
            canManage
            onDone={() => setPanel(null)}
          />
        )}
      </Dialog>
      <ConfirmAction
        target={removing}
        onClose={() => setRemoving(null)}
        title="Remove these rules?"
        description={(set) =>
          `${scopeLabel(set)} will go back to following ${set.product ? 'its category’s rules and the business default' : 'the business default'}. Bookings that were already confirmed are not changed.`
        }
        confirmLabel="Remove rules"
        action={(set) => api.rentalRules.remove(set.id)}
        success={(set) => ({ title: 'Rules removed', description: scopeLabel(set) })}
      />
    </Card>
  );
}

function RuleSets({ canManage }: { canManage: boolean }) {
  const ruleSets = useQuery({
    queryKey: queryKeys.pricing.rentalRuleSets,
    queryFn: ({ signal }) => api.rentalRules.list({ signal }),
  });

  if (!ruleSets.data) {
    return (
      <Card>
        {ruleSets.isPending ? (
          <RowsSkeleton label="Loading the rental rules" rows={8} />
        ) : (
          <ErrorState
            subject="the rental rules"
            error={ruleSets.error}
            onRetry={() => void ruleSets.refetch()}
            retrying={ruleSets.isFetching}
          />
        )}
      </Card>
    );
  }

  const businessDefault = ruleSets.data.find(isDefault);
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Business default</CardTitle>
          <CardDescription>
            The rules for everything you rent out, unless a category or product has its own.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <RentalRulesForm
            // The first save creates the rule set; from then on the form edits it.
            key={businessDefault?.id ?? 'new'}
            mode="default"
            ruleSet={businessDefault}
            canManage={canManage}
          />
        </CardContent>
      </Card>
      <Overrides ruleSets={ruleSets.data} canManage={canManage} />
    </>
  );
}

export function RentalRules() {
  const { can } = useAuth();
  const canManage = can('pricing.manage');
  return (
    <>
      <PageHeader
        title="Rental rules"
        description="How long things can be rented, how far ahead, the time kept free around a rental, deposits, late fees, and refunds."
      />
      <RequirePermission permission="pricing.manage">
        <RuleSets canManage={canManage} />
        <BlackoutsCard canManage={canManage} />
      </RequirePermission>
    </>
  );
}
