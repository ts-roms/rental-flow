'use client';

import type { AssetDetail } from '@rentflow/types';
import { Alert, Button, Card, CardContent, EmptyState, cn } from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  ClipboardList,
  FileText,
  Gauge,
  History,
  MapPin,
  QrCode,
  Receipt,
  type LucideIcon,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { ASSET_STATUS, StatusBadge } from '@/components/catalog/labels';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { IconCardHeader } from '@/components/icon-card-header';
import { AssetActionDialog, type AssetAction } from '@/components/inventory/asset-actions';
import { AssetForm } from '@/components/inventory/asset-form';
import { AssetQr } from '@/components/inventory/asset-qr';
import { Condition } from '@/components/inventory/assets-table';
import { UnitMaintenanceCard } from '@/components/maintenance/unit-history-card';
import { MovementsTable } from '@/components/inventory/movements-table';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatCalendarDate, formatDate, formatDateTime, formatMoney } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';

const PARENTS = [{ href: '/app/assets', label: 'Assets' }];

/** One fact about the asset at the top of its page. */
function Fact({
  icon: Icon,
  label,
  note,
  children,
}: {
  icon: LucideIcon;
  label: string;
  note: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-border bg-card p-4">
      <span
        aria-hidden="true"
        className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"
      >
        <Icon className="size-5" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="text-xs text-muted-foreground">{label}</span>
        <div>{children}</div>
        <span className="text-xs text-muted-foreground">{note}</span>
      </div>
    </div>
  );
}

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
  const lastCheck = asset.conditionHistory[0];

  return (
    <>
      <PageHeader
        parents={PARENTS}
        title={asset.assetTag}
        description={
          can('catalog.read') ? (
            <TextLink href={`/app/products/${asset.product.id}`}>{productName}</TextLink>
          ) : (
            productName
          )
        }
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

      {/* Separate facts: whether it can work, what shape it is in, where it is, and what it cost. */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Fact icon={Activity} label="Operational status" note="Whether it can be put to work.">
          <StatusBadge map={ASSET_STATUS} status={asset.operationalStatus} />
        </Fact>
        <Fact
          icon={Gauge}
          label="Physical condition"
          note={
            lastCheck
              ? `Recorded ${formatDate(lastCheck.recordedAt, timezone)}${lastCheck.recordedBy ? ` by ${lastCheck.recordedBy}` : ''}.`
              : 'The state of the item when last inspected.'
          }
        >
          <Condition condition={asset.condition} />
        </Fact>
        <Fact
          icon={MapPin}
          label="Branch"
          note="Moved only with Transfer, so each move is recorded."
        >
          <span className="font-semibold">{asset.branch.name}</span>
        </Fact>
        <Fact
          icon={Receipt}
          label="Bought"
          note={
            asset.replacementValue === null
              ? "Replacement value: the product's."
              : `Replacement value: ${money(asset.replacementValue)}.`
          }
        >
          <span className="font-semibold tabular-nums">
            {asset.purchaseCost === null ? 'Cost not recorded' : money(asset.purchaseCost)}
          </span>
          {asset.purchaseDate && (
            <span className="text-sm text-muted-foreground">
              {' '}
              on {formatCalendarDate(asset.purchaseDate)}
            </span>
          )}
        </Fact>
      </div>

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <div className="flex min-w-0 flex-col gap-6">
          <Card>
            <IconCardHeader
              icon={FileText}
              title="Details"
              description="Branch, condition, and status change through their own actions, so each leaves a record."
            />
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
            <IconCardHeader
              icon={History}
              title="Recent movements"
              description="The twenty most recent changes to this asset."
            />
            {asset.movements.length === 0 ? (
              <EmptyState icon={<History />} title="No movements yet" />
            ) : (
              <MovementsTable movements={asset.movements} hideItem />
            )}
          </Card>
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          <Card>
            <IconCardHeader
              icon={QrCode}
              title="Label"
              description="Scan to look this item up by its tag."
            />
            <CardContent className="flex flex-col items-center gap-3">
              <AssetQr assetTag={asset.assetTag} caption={productName} />
              <p className="text-center text-xs text-muted-foreground">
                Updated {formatDateTime(asset.updatedAt, timezone)}
              </p>
            </CardContent>
          </Card>

          <Card>
            <IconCardHeader
              icon={ClipboardList}
              title="Condition history"
              description="Newest first."
            />
            {asset.conditionHistory.length === 0 ? (
              <EmptyState icon={<ClipboardList />} title="No condition records yet" />
            ) : (
              <CardContent>
                <ol className="flex flex-col">
                  {asset.conditionHistory.map((entry, index) => (
                    <li
                      key={`${entry.recordedAt}-${index}`}
                      className="relative flex gap-3 pb-5 last:pb-0"
                    >
                      {index < asset.conditionHistory.length - 1 && (
                        <span
                          aria-hidden="true"
                          className="absolute left-[0.4375rem] top-5 h-[calc(100%-1rem)] w-px bg-border"
                        />
                      )}
                      <span
                        aria-hidden="true"
                        className={cn(
                          'mt-1 size-3.5 shrink-0 rounded-full border-2 border-card ring-2',
                          index === 0
                            ? 'bg-primary ring-primary/30'
                            : 'bg-muted-foreground/40 ring-border',
                        )}
                      />
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <Condition condition={entry.condition} />
                        {entry.notes && (
                          <p className="break-words text-sm text-muted-foreground">{entry.notes}</p>
                        )}
                        <span className="text-xs text-muted-foreground">
                          {formatDateTime(entry.recordedAt, timezone)}
                          {entry.recordedBy ? ` · ${entry.recordedBy}` : ''}
                        </span>
                      </div>
                    </li>
                  ))}
                </ol>
              </CardContent>
            )}
          </Card>
        </div>
      </div>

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
