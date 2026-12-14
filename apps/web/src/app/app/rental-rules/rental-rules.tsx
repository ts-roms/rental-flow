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
import { ArrowRight, Building2, FolderTree, Layers, Package, Plus } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { ConfirmAction } from '@/components/catalog/confirm-action';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { PageHeader } from '@/components/page-header';
import { describeRules, scopeLabel } from '@/components/pricing/labels';
import { RowActions, RowTile } from '@/components/pricing/list-section';
import { RentalRulesForm } from '@/components/pricing/rental-rules-form';
import { RequirePermission } from '@/components/require-permission';
import { api } from '@/lib/api';
import { useAuth, useSession } from '@/lib/auth';
import { queryKeys } from '@/lib/query-keys';
import { BlackoutsCard } from './blackouts-card';

type Panel = { mode: 'create' } | { mode: 'edit'; ruleSet: RentalRuleSetInfo };

const isDefault = (set: RentalRuleSetInfo) => set.category === null && set.product === null;

/** A section's header: an icon tile beside the title and description. */
function SectionTitle({
  icon,
  title,
  children,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start gap-3">
      <span
        aria-hidden="true"
        className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary [&_svg]:size-5"
      >
        {icon}
      </span>
      <div className="flex flex-col gap-1">
        <CardTitle>{title}</CardTitle>
        <CardDescription>{children}</CardDescription>
      </div>
    </div>
  );
}

/** Which rules win: the product's, then its category's, then the business default. */
function Precedence() {
  const steps = [
    { icon: Package, label: 'Product' },
    { icon: FolderTree, label: 'Category' },
    { icon: Building2, label: 'Business default' },
  ];
  return (
    <ol
      aria-label="Which rules apply first"
      className="flex flex-wrap items-center gap-2 px-5 pb-4"
    >
      {steps.map((step, index) => (
        <li key={step.label} className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1 text-xs font-medium">
            <step.icon aria-hidden="true" className="size-3.5 text-muted-foreground" />
            {step.label}
          </span>
          {index < steps.length - 1 && (
            <ArrowRight aria-hidden="true" className="size-3.5 text-muted-foreground" />
          )}
        </li>
      ))}
    </ol>
  );
}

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
        <SectionTitle icon={<Layers />} title="Rules for one category or product">
          Where a category or product needs something different. A product&apos;s rules come first,
          then its category&apos;s, then the business default.
        </SectionTitle>
        {canManage && (
          <Button size="sm" onClick={() => setPanel({ mode: 'create' })}>
            <Plus aria-hidden="true" />
            Add rules
          </Button>
        )}
      </CardHeader>
      <Precedence />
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
                  <TableCell className="whitespace-nowrap">
                    <span className="flex items-center gap-3">
                      {set.product ? (
                        <RowTile tone="bg-chart-violet/15 text-chart-violet">
                          <Package />
                        </RowTile>
                      ) : (
                        <RowTile tone="bg-chart-blue/15 text-chart-blue">
                          <FolderTree />
                        </RowTile>
                      )}
                      <span className="font-medium">{scopeLabel(set)}</span>
                    </span>
                  </TableCell>
                  <TableCell className="min-w-64">
                    {facts.length === 0 ? (
                      <span className="text-muted-foreground">
                        Nothing: it follows the general rules.
                      </span>
                    ) : (
                      <ul className="flex flex-wrap gap-1.5">
                        {facts.map((fact) => (
                          <li
                            key={fact.label}
                            className="rounded-md border border-border bg-muted/40 px-2 py-0.5 text-xs"
                          >
                            <span className="text-muted-foreground">{fact.label}: </span>
                            <span className="font-medium">{fact.value}</span>
                          </li>
                        ))}
                      </ul>
                    )}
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
          <SectionTitle icon={<Building2 />} title="Business default">
            The rules for everything you rent out, unless a category or product has its own.
          </SectionTitle>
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
