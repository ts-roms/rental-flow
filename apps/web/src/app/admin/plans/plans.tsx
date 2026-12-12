'use client';

import type { PlanInfo } from '@rentflow/types';
import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@rentflow/ui';
import { Package, Plus } from 'lucide-react';
import { useState } from 'react';
import { ADMIN_ROOT } from '@/components/admin-shell/admin-nav-items';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { PageHeader } from '@/components/page-header';
import { formatLimit, formatPrice } from '@/lib/format';
import { usePlatformPlans } from '@/lib/queries';
import { PlanForm } from './plan-form';

type Panel = { mode: 'create' } | { mode: 'edit'; plan: PlanInfo };

function limitsSummary({ limits }: PlanInfo): string {
  return [
    `${formatLimit(limits.maxUsers)} users`,
    `${formatLimit(limits.maxBranches)} branches`,
    `${limits.maxStorageMb === null ? 'Unlimited' : `${limits.maxStorageMb.toLocaleString()} MB`} storage`,
    `${formatLimit(limits.maxBookingsPerMonth)} bookings/month`,
    `${formatLimit(limits.maxBusinessTypes)} main categories`,
  ].join(' · ');
}

function PlansTable({ onOpen }: { onOpen: (panel: Panel) => void }) {
  const plans = usePlatformPlans();

  if (plans.isPending) return <RowsSkeleton label="Loading plans" />;
  if (plans.isError) {
    return (
      <ErrorState
        subject="the plans"
        error={plans.error}
        onRetry={() => void plans.refetch()}
        retrying={plans.isFetching}
      />
    );
  }
  if (plans.data.length === 0) {
    return (
      <EmptyState
        icon={<Package />}
        title="No plans yet"
        description="Create a plan so businesses have something to subscribe to."
        action={
          <Button onClick={() => onOpen({ mode: 'create' })}>
            <Plus aria-hidden="true" />
            New plan
          </Button>
        }
      />
    );
  }

  const sorted = [...plans.data].sort((a, b) => a.sortOrder - b.sortOrder);

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Key</TableHead>
          <TableHead className="text-right">Monthly</TableHead>
          <TableHead className="text-right">Annual</TableHead>
          <TableHead className="text-right">Trial days</TableHead>
          <TableHead>Limits</TableHead>
          <TableHead>Visibility</TableHead>
          <TableHead>Status</TableHead>
          <TableHead className="text-right">Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {sorted.map((plan) => (
          <TableRow key={plan.id}>
            <TableCell className="whitespace-nowrap font-medium">{plan.name}</TableCell>
            <TableCell>
              <code className="text-xs">{plan.key}</code>
            </TableCell>
            <TableCell className="whitespace-nowrap text-right tabular-nums">
              {formatPrice(plan.monthlyPrice, plan.currency)}
            </TableCell>
            <TableCell className="whitespace-nowrap text-right tabular-nums">
              {formatPrice(plan.annualPrice, plan.currency)}
            </TableCell>
            <TableCell className="text-right tabular-nums">{plan.trialDays}</TableCell>
            <TableCell className="min-w-64 text-muted-foreground">{limitsSummary(plan)}</TableCell>
            <TableCell>
              {plan.isPublic ? <Badge variant="info">Public</Badge> : <Badge>Hidden</Badge>}
            </TableCell>
            <TableCell>
              {plan.isActive ? <Badge variant="success">Active</Badge> : <Badge>Inactive</Badge>}
            </TableCell>
            <TableCell className="text-right">
              <Button
                variant="outline"
                size="sm"
                aria-label={`Edit ${plan.name}`}
                onClick={() => onOpen({ mode: 'edit', plan })}
              >
                Edit
              </Button>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function Plans() {
  const [panel, setPanel] = useState<Panel | null>(null);
  const close = () => setPanel(null);

  return (
    <>
      <PageHeader
        root={ADMIN_ROOT}
        title="Plans"
        description="The subscription plans businesses can be on."
        actions={
          <Button onClick={() => setPanel({ mode: 'create' })}>
            <Plus aria-hidden="true" />
            New plan
          </Button>
        }
      />
      <Card>
        <PlansTable onOpen={setPanel} />
      </Card>

      <Dialog
        open={panel !== null}
        onClose={close}
        size="lg"
        title={panel?.mode === 'edit' ? `Edit ${panel.plan.name}` : 'New plan'}
      >
        {panel && <PlanForm plan={panel.mode === 'edit' ? panel.plan : undefined} onDone={close} />}
      </Dialog>
    </>
  );
}
