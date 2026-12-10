'use client';

import type { MaintenanceUnit } from '@rentflow/types';
import { Alert, Button, Field, Input, RadioGroup, Spinner } from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ASSET_STATUS, RESOURCE_STATUS } from '@/components/catalog/labels';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';
import { useDebounced } from '@/lib/use-debounced';

const RESULTS = 8;

/** The asset or resource chosen for a piece of maintenance. */
export interface PickedUnit {
  kind: 'ASSET' | 'RESOURCE';
  id: string;
  /** Asset tag, or resource name. */
  label: string;
  productName: string;
  /** Known when the unit was picked from a list; decides the time zone of planned times. */
  branchId?: string;
  branchName?: string;
}

export function pickedFrom(
  unit: MaintenanceUnit,
  branch?: { id: string; name: string },
): PickedUnit {
  return {
    kind: unit.kind,
    id: unit.id,
    label: unit.label,
    productName: unit.productName,
    branchId: branch?.id,
    branchName: branch?.name,
  };
}

/** The unit the way the API takes it. */
export function unitBody(unit: PickedUnit): { assetId: string } | { resourceId: string } {
  return unit.kind === 'ASSET' ? { assetId: unit.id } : { resourceId: unit.id };
}

/** One line naming a unit: "CAM-001 · Sony A7 IV · Main branch". */
export function unitLine(unit: PickedUnit): string {
  return [unit.productName, unit.branchName].filter(Boolean).join(' · ');
}

interface Row extends PickedUnit {
  status: string;
  selectable: boolean;
}

interface UnitPickerProps {
  value: PickedUnit | null;
  onChange: (unit: PickedUnit | null) => void;
  error?: string;
  /** The unit cannot be changed, for example when the work answers a request. */
  fixed?: boolean;
}

/** Chooses one asset or one bookable resource: first the kind, then a search. */
export function UnitPicker({ value, onChange, error, fixed = false }: UnitPickerProps) {
  const { can } = useAuth();
  const canList = can('inventory.read');
  const [kind, setKind] = useState<PickedUnit['kind']>('ASSET');
  const [search, setSearch] = useState('');
  const settled = useDebounced(search.trim(), 300);
  const query = { kind, q: settled || undefined, pageSize: RESULTS };

  const results = useQuery({
    queryKey: queryKeys.maintenance.units(query),
    queryFn: async ({ signal }): Promise<{ rows: Row[]; total: number }> => {
      const paging = { q: query.q, pageSize: RESULTS };
      if (kind === 'ASSET') {
        const found = await api.assets.list(paging, { signal });
        return {
          total: found.pagination.total,
          rows: found.items.map((asset) => ({
            kind: 'ASSET',
            id: asset.id,
            label: asset.assetTag,
            productName: asset.variant
              ? `${asset.product.name} (${asset.variant.name})`
              : asset.product.name,
            branchId: asset.branch.id,
            branchName: asset.branch.name,
            status: ASSET_STATUS[asset.operationalStatus].label,
            // Nothing more is done to an asset that has been retired.
            selectable: asset.operationalStatus !== 'RETIRED',
          })),
        };
      }
      const found = await api.resources.list(paging, { signal });
      return {
        total: found.pagination.total,
        rows: found.items.map((resource) => ({
          kind: 'RESOURCE',
          id: resource.id,
          label: resource.name,
          productName: resource.product.name,
          branchId: resource.branch.id,
          branchName: resource.branch.name,
          status: RESOURCE_STATUS[resource.status].label,
          selectable: true,
        })),
      };
    },
    enabled: canList && value === null && !fixed,
  });

  const problem = error && (
    <p role="alert" className="text-xs font-medium text-destructive">
      {error}
    </p>
  );

  if (value) {
    return (
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-md border border-border p-3">
          <div className="flex min-w-0 flex-col gap-0.5 text-sm">
            <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {value.kind === 'ASSET' ? 'Asset' : 'Resource'}
            </span>
            <span className="break-words font-medium">{value.label}</span>
            <span className="break-words text-muted-foreground">{unitLine(value)}</span>
          </div>
          {!fixed && (
            <Button variant="outline" size="sm" onClick={() => onChange(null)}>
              Change
            </Button>
          )}
        </div>
        {problem}
      </div>
    );
  }

  if (!canList) {
    return (
      <div className="flex flex-col gap-2">
        <Alert variant="info" title="Your role cannot see assets and resources">
          Open this from the page of the asset or resource, or ask an owner or administrator for
          access to the inventory.
        </Alert>
        {problem}
      </div>
    );
  }

  const rows = results.data?.rows ?? [];
  const waiting = results.isPending || settled !== search.trim();
  const noun = kind === 'ASSET' ? 'asset' : 'resource';

  return (
    <div className="flex flex-col gap-3">
      <RadioGroup<PickedUnit['kind']>
        legend="What is it about?"
        showLegend
        layout="segmented"
        value={kind}
        onChange={(next) => {
          setKind(next);
          setSearch('');
        }}
        options={[
          { value: 'ASSET', label: 'An asset' },
          { value: 'RESOURCE', label: 'A resource' },
        ]}
      />
      <Field
        label={kind === 'ASSET' ? 'Find the asset' : 'Find the resource'}
        hint={
          kind === 'ASSET'
            ? 'Search by asset tag, serial number, or barcode.'
            : 'Search by name or code, such as a court or a room.'
        }
        error={error}
      >
        {(props) => (
          <Input
            type="search"
            autoComplete="off"
            maxLength={80}
            placeholder="Start typing…"
            {...props}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        )}
      </Field>
      {results.isError ? (
        <Alert variant="danger" title={`We could not load the ${noun}s`}>
          {errorMessage(results.error)}
        </Alert>
      ) : waiting ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner /> Looking for {noun}s…
        </p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {settled ? `No ${noun} matches “${settled}”.` : `There are no ${noun}s yet.`}
        </p>
      ) : (
        <ul
          aria-label={`Matching ${noun}s`}
          className="divide-y divide-border rounded-md border border-border"
        >
          {rows.map((row) => (
            <li key={row.id}>
              <button
                type="button"
                disabled={!row.selectable}
                onClick={() =>
                  onChange({
                    kind: row.kind,
                    id: row.id,
                    label: row.label,
                    productName: row.productName,
                    branchId: row.branchId,
                    branchName: row.branchName,
                  })
                }
                className="flex w-full flex-col gap-0.5 px-3 py-2 text-left text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-transparent"
              >
                <span className="font-medium">{row.label}</span>
                <span className="break-words text-xs text-muted-foreground">
                  {unitLine(row)} · {row.status}
                </span>
              </button>
            </li>
          ))}
          {(results.data?.total ?? 0) > rows.length && (
            <li className="px-3 py-2 text-xs text-muted-foreground">
              Showing the first {rows.length}. Type more to narrow the list.
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
