'use client';

import type { AssetDetail } from '@rentflow/types';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { ClipboardList, History } from 'lucide-react';
import { useState } from 'react';
import { ASSET_STATUS, CONDITION_LABELS, StatusBadge } from '@/components/catalog/labels';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { Detail, DetailList } from '@/components/detail-list';
import { AssetActionDialog, type AssetAction } from '@/components/inventory/asset-actions';
import { AssetForm } from '@/components/inventory/asset-form';
import { AssetQr } from '@/components/inventory/asset-qr';
import { UnitMaintenanceCard } from '@/components/maintenance/unit-history-card';
import { MovementsTable } from '@/components/inventory/movements-table';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatCalendarDate, formatDateTime, formatMoney } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';

const PARENTS = [{ href: '/app/assets', label: 'Assets' }];

function AssetView({ asset }: { asset: AssetDetail }) {
  const { can, session } = useAuth();
  const [action, setAction] = useState<AssetAction | null>(null);
  const retired = asset.operationalStatus === 'RETIRED';
  const canManage = can('inventory.manage') && !retired;
  const timezone = session?.tenant?.timezone;
  const currency = session?.tenant?.currency ?? 'PHP';
  const money = (amount: string | null) => (amount === null ? '—' : formatMoney(amount, currency));
  const productName = asset.variant
    ? `${asset.product.name} (${asset.variant.name})`
    : asset.product.name;

  return (
    <>
      <PageHeader
        parents={PARENTS}
        title={asset.assetTag}
        description={productName}
        badge={<StatusBadge map={ASSET_STATUS} status={asset.operationalStatus} />}
        actions={
          canManage && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setAction('status')}>
                Set status
              </Button>
              <Button variant="outline" onClick={() => setAction('condition')}>
                Record condition
              </Button>
              <Button variant="outline" onClick={() => setAction('transfer')}>
                Transfer
              </Button>
              <Button
                variant="outline"
                className="text-destructive"
                onClick={() => setAction('retire')}
              >
                Retire
              </Button>
            </div>
          )
        }
      />

      {retired && (
        <Alert variant="info" title="This asset is retired">
          {asset.retiredAt && `Retired on ${formatDateTime(asset.retiredAt, timezone)}. `}
          {asset.retirementReason && `Reason: ${asset.retirementReason}. `}
          It can no longer be changed or rented; its history is kept.
        </Alert>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[1fr_auto]">
        <Card>
          <CardHeader>
            <CardTitle>Overview</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {/* Two separate facts: whether it can work, and what shape it is in. */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5 rounded-md border border-border p-3">
                <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Operational status
                </span>
                <span>
                  <StatusBadge map={ASSET_STATUS} status={asset.operationalStatus} />
                </span>
                <span className="text-xs text-muted-foreground">
                  Whether the item can be put to work.
                </span>
              </div>
              <div className="flex flex-col gap-1.5 rounded-md border border-border p-3">
                <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Physical condition
                </span>
                <span className="text-sm font-semibold">{CONDITION_LABELS[asset.condition]}</span>
                <span className="text-xs text-muted-foreground">
                  The state of the item when last inspected.
                </span>
              </div>
            </div>
            <DetailList>
              <Detail label="Product">
                {can('catalog.read') ? (
                  <TextLink href={`/app/products/${asset.product.id}`}>{productName}</TextLink>
                ) : (
                  productName
                )}
              </Detail>
              <Detail label="Branch">{asset.branch.name}</Detail>
              <Detail label="Serial number">{asset.serialNumber ?? '—'}</Detail>
              <Detail label="Barcode">{asset.barcode ?? '—'}</Detail>
              <Detail label="Purchase date">
                {asset.purchaseDate ? formatCalendarDate(asset.purchaseDate) : '—'}
              </Detail>
              <Detail label="Purchase cost">{money(asset.purchaseCost)}</Detail>
              <Detail label="Replacement value">
                {asset.replacementValue === null
                  ? "Uses the product's"
                  : money(asset.replacementValue)}
              </Detail>
              <Detail label="Last updated">{formatDateTime(asset.updatedAt, timezone)}</Detail>
            </DetailList>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Label</CardTitle>
            <CardDescription>Scan to look this item up by its tag.</CardDescription>
          </CardHeader>
          <CardContent>
            <AssetQr assetTag={asset.assetTag} caption={productName} />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Details</CardTitle>
          <CardDescription>
            Branch, condition, and status change through their own actions, so each leaves a record.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <AssetForm asset={asset} readOnly={!canManage} />
        </CardContent>
      </Card>

      <UnitMaintenanceCard
        unit={{
          kind: 'ASSET',
          id: asset.id,
          label: asset.assetTag,
          productName,
          branchId: asset.branch.id,
          branchName: asset.branch.name,
        }}
        actionable={!retired}
      />

      <Card>
        <CardHeader>
          <CardTitle>Condition history</CardTitle>
        </CardHeader>
        {asset.conditionHistory.length === 0 ? (
          <EmptyState icon={<ClipboardList />} title="No condition records yet" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Recorded</TableHead>
                <TableHead>Condition</TableHead>
                <TableHead>Notes</TableHead>
                <TableHead>By</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {asset.conditionHistory.map((entry, index) => (
                <TableRow key={`${entry.recordedAt}-${index}`}>
                  <TableCell className="whitespace-nowrap">
                    {formatDateTime(entry.recordedAt, timezone)}
                  </TableCell>
                  <TableCell className="font-medium">{CONDITION_LABELS[entry.condition]}</TableCell>
                  <TableCell className="max-w-md">{entry.notes || '—'}</TableCell>
                  <TableCell className="whitespace-nowrap">{entry.recordedBy ?? '—'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Recent movements</CardTitle>
          <CardDescription>The twenty most recent changes to this asset.</CardDescription>
        </CardHeader>
        {asset.movements.length === 0 ? (
          <EmptyState icon={<History />} title="No movements yet" />
        ) : (
          <MovementsTable movements={asset.movements} hideItem />
        )}
      </Card>

      <AssetActionDialog asset={asset} action={action} onClose={() => setAction(null)} />
    </>
  );
}

function AssetLoader({ id }: { id: string }) {
  const asset = useQuery({
    queryKey: queryKeys.catalog.asset(id),
    queryFn: ({ signal }) => api.assets.get(id, { signal }),
  });
  // Data from an earlier load stays on screen if a background refresh fails.
  if (asset.data) return <AssetView key={asset.data.id} asset={asset.data} />;
  return (
    <>
      <PageHeader parents={PARENTS} title="Asset" />
      <Card>
        {asset.isPending ? (
          <RowsSkeleton label="Loading the asset" rows={8} />
        ) : (
          <ErrorState
            subject="this asset"
            error={asset.error}
            onRetry={() => void asset.refetch()}
            retrying={asset.isFetching}
          />
        )}
      </Card>
    </>
  );
}

export function AssetDetailPage({ id }: { id: string }) {
  return (
    <RequirePermission permission="inventory.read">
      <AssetLoader id={id} />
    </RequirePermission>
  );
}
