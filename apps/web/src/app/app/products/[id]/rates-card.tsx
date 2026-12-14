'use client';

import {
  RATE_UNIT_LABELS,
  RATE_UNITS,
  type ProductDetail,
  type RateInfo,
  type RateUnit,
} from '@rentflow/types';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Field,
  Input,
  Select,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useToast,
} from '@rentflow/ui';
import { productRatesSchema } from '@rentflow/validation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Calculator, Plus, Tag, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { Fragment, useState } from 'react';
import { CardIconTile } from '@/components/icon-card-header';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { useActiveBranches } from '@/components/inventory/use-active-branches';
import {
  apiFieldErrors,
  issueErrors,
  wholeNumber,
  type FieldErrors,
} from '@/components/pricing/form-issues';
import { RATE_UNIT_OPTIONS } from '@/components/pricing/labels';
import { api } from '@/lib/api';
import { useAuth, useSession } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';
import { formatMoney } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';

const MAX_TIERS = 10;

interface TierRow {
  key: number;
  fromUnits: string;
  amount: string;
}

/** One rate as it is typed. Empty variant or branch means all of them. */
interface RateRow {
  key: number;
  variantId: string;
  branchId: string;
  unit: RateUnit;
  amount: string;
  tiers: TierRow[];
}

// React keys for rows, so inputs keep their focus when a row above is removed.
let sequence = 0;
const nextKey = () => ++sequence;

/** Rates for everything first, then the more specific ones, each in order of unit. */
function sorted(rates: readonly RateInfo[]): RateInfo[] {
  const rank = (rate: RateInfo) => (rate.variant ? 2 : 0) + (rate.branch ? 1 : 0);
  return [...rates].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (a.variant?.name ?? '').localeCompare(b.variant?.name ?? '') ||
      (a.branch?.name ?? '').localeCompare(b.branch?.name ?? '') ||
      RATE_UNITS.indexOf(a.unit) - RATE_UNITS.indexOf(b.unit),
  );
}

function toRows(rates: readonly RateInfo[]): RateRow[] {
  return sorted(rates).map((rate) => ({
    key: nextKey(),
    variantId: rate.variant?.id ?? '',
    branchId: rate.branch?.id ?? '',
    unit: rate.unit,
    amount: rate.amount,
    tiers: rate.tiers.map((tier) => ({
      key: nextKey(),
      fromUnits: String(tier.fromUnits),
      amount: tier.amount,
    })),
  }));
}

function scopeText(rate: RateInfo): string {
  return `${rate.variant ? rate.variant.name : 'All variants'} · ${rate.branch ? rate.branch.name : 'All branches'}`;
}

function RatesTable({ rates, currency }: { rates: readonly RateInfo[]; currency: string }) {
  const list = sorted(rates);
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Charged</TableHead>
          <TableHead className="text-right">Price</TableHead>
          <TableHead>Lower price for longer rentals</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {list.map((rate, index) => {
          const scope = scopeText(rate);
          const previous = list[index - 1];
          return (
            <Fragment key={rate.id}>
              {(!previous || scopeText(previous) !== scope) && (
                <TableRow>
                  <th
                    scope="colgroup"
                    colSpan={3}
                    className="bg-muted px-4 py-2 text-left text-xs font-medium"
                  >
                    {scope}
                  </th>
                </TableRow>
              )}
              <TableRow>
                <TableCell className="whitespace-nowrap">{RATE_UNIT_OPTIONS[rate.unit]}</TableCell>
                <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">
                  {formatMoney(rate.amount, currency)}
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {rate.tiers.length === 0
                    ? '—'
                    : rate.tiers
                        .map(
                          (tier) =>
                            `From ${tier.fromUnits} ${RATE_UNIT_LABELS[rate.unit]}s: ${formatMoney(tier.amount, currency)} each`,
                        )
                        .join(' · ')}
                </TableCell>
              </TableRow>
            </Fragment>
          );
        })}
      </TableBody>
    </Table>
  );
}

function RatesEditor({ product, rates }: { product: ProductDetail; rates: readonly RateInfo[] }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const currency = useSession().tenant?.currency ?? '';
  const { branches } = useActiveBranches();
  const [rows, setRows] = useState(() => toRows(rates));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  // A branch or variant a saved rate names stays selectable when it is no longer active.
  const branchOptions = [
    ...branches.map((branch) => ({ id: branch.id, name: branch.name })),
    ...rates.flatMap((rate) =>
      rate.branch && !branches.some((branch) => branch.id === rate.branch?.id) ? [rate.branch] : [],
    ),
  ].filter((option, index, all) => all.findIndex((other) => other.id === option.id) === index);
  const hasVariants = product.variants.length > 0;

  /** Replaces the rows. Row positions may have moved, so messages placed by position are dropped. */
  function restructure(next: RateRow[]) {
    setRows(next);
    setErrors({});
    setMessage(null);
    setDirty(true);
  }

  function update(index: number, patch: Partial<RateRow>) {
    setRows(rows.map((row, position) => (position === index ? { ...row, ...patch } : row)));
    setErrors((current) =>
      Object.fromEntries(Object.entries(current).filter(([path]) => !path.startsWith(`${index}.`))),
    );
    setMessage(null);
    setDirty(true);
  }

  async function save() {
    const parsed = productRatesSchema.safeParse({
      rates: rows.map((row) => ({
        variantId: row.variantId || null,
        branchId: row.branchId || null,
        unit: row.unit,
        amount: row.amount.trim(),
        tiers: row.tiers.map((tier) => ({
          fromUnits: wholeNumber(tier.fromUnits) ?? Number.NaN,
          amount: tier.amount.trim(),
        })),
      })),
    });
    if (!parsed.success) {
      setErrors(issueErrors(parsed.error.issues, { prefix: 'rates' }));
      setMessage('Some rates need attention. See the messages next to them.');
      return;
    }

    setSaving(true);
    setErrors({});
    setMessage(null);
    try {
      const saved = await api.pricing.replaceRates(product.id, parsed.data);
      queryClient.setQueryData(queryKeys.pricing.rates(product.id), saved);
      setRows(toRows(saved));
      setDirty(false);
      toast({ title: 'Rates saved', description: product.name });
    } catch (error) {
      setErrors(apiFieldErrors(error, 'rates'));
      setMessage(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {message && <Alert variant="danger">{message}</Alert>}
      {rows.length === 0 && (
        <Alert variant="info" title="No rates yet">
          This product cannot be priced or quoted until it has at least one rate.
        </Alert>
      )}

      <fieldset disabled={saving} className="min-w-0">
        <legend className="sr-only">Rates</legend>
        <ul className="flex flex-col gap-3">
          {rows.map((row, index) => {
            const name = `Rate ${index + 1}`;
            const unitWord = `${RATE_UNIT_LABELS[row.unit]}s`;
            const tiersError = errors[`${index}.tiers`];
            return (
              <li key={row.key} className="flex flex-col gap-3 rounded-md border border-border p-4">
                <div
                  className={`grid items-start gap-3 sm:grid-cols-2 ${hasVariants ? 'lg:grid-cols-[1fr_1fr_1fr_9rem_auto]' : 'lg:grid-cols-[1fr_1fr_9rem_auto]'}`}
                >
                  {hasVariants && (
                    <Field label="Variant" error={errors[`${index}.variantId`]}>
                      {(props) => (
                        <Select
                          {...props}
                          value={row.variantId}
                          onChange={(event) => update(index, { variantId: event.target.value })}
                        >
                          <option value="">All variants</option>
                          {product.variants.map((variant) => (
                            <option key={variant.id} value={variant.id}>
                              {variant.isActive ? variant.name : `${variant.name} (inactive)`}
                            </option>
                          ))}
                        </Select>
                      )}
                    </Field>
                  )}
                  <Field label="Branch" error={errors[`${index}.branchId`]}>
                    {(props) => (
                      <Select
                        {...props}
                        value={row.branchId}
                        onChange={(event) => update(index, { branchId: event.target.value })}
                      >
                        <option value="">All branches</option>
                        {branchOptions.map((branch) => (
                          <option key={branch.id} value={branch.id}>
                            {branch.name}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                  <Field label="Charged" error={errors[`${index}.unit`]}>
                    {(props) => (
                      <Select
                        {...props}
                        value={row.unit}
                        onChange={(event) => {
                          const unit = event.target.value as RateUnit;
                          // A fixed price has no tiers.
                          update(index, { unit, tiers: unit === 'FIXED' ? [] : row.tiers });
                        }}
                      >
                        {RATE_UNITS.map((unit) => (
                          <option key={unit} value={unit}>
                            {RATE_UNIT_OPTIONS[unit]}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                  <Field
                    label={`Price${currency ? ` (${currency})` : ''}`}
                    error={errors[`${index}.amount`]}
                  >
                    {(props) => (
                      <Input
                        autoComplete="off"
                        inputMode="decimal"
                        maxLength={12}
                        className="tabular-nums"
                        {...props}
                        value={row.amount}
                        onChange={(event) => update(index, { amount: event.target.value })}
                      />
                    )}
                  </Field>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="lg:mt-[1.375rem]"
                    aria-label={`Remove ${name.toLowerCase()}`}
                    onClick={() => restructure(rows.filter((other) => other.key !== row.key))}
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </div>

                {row.unit !== 'FIXED' && (
                  <div className="flex flex-col gap-2">
                    {row.tiers.map((tier, position) => {
                      const fromError = errors[`${index}.tiers.${position}.fromUnits`];
                      const amountError = errors[`${index}.tiers.${position}.amount`];
                      const problems = [fromError, amountError].filter(Boolean);
                      const errorId = `rate-${row.key}-tier-${tier.key}-errors`;
                      const tierName = `${name}, lower price ${position + 1}`;
                      const edit = (patch: Partial<TierRow>) =>
                        update(index, {
                          tiers: row.tiers.map((other) =>
                            other.key === tier.key ? { ...other, ...patch } : other,
                          ),
                        });
                      return (
                        <div key={tier.key} className="flex flex-col gap-1">
                          <div className="flex flex-wrap items-center gap-2 text-sm">
                            <span className="text-muted-foreground">From</span>
                            <Input
                              type="number"
                              min={2}
                              step={1}
                              aria-label={`${tierName}: from how many ${unitWord}`}
                              aria-invalid={Boolean(fromError)}
                              aria-describedby={problems.length > 0 ? errorId : undefined}
                              className="w-20 tabular-nums"
                              value={tier.fromUnits}
                              onChange={(event) => edit({ fromUnits: event.target.value })}
                            />
                            <span className="text-muted-foreground">{unitWord}, each costs</span>
                            <Input
                              autoComplete="off"
                              inputMode="decimal"
                              maxLength={12}
                              aria-label={`${tierName}: price per ${RATE_UNIT_LABELS[row.unit]}`}
                              aria-invalid={Boolean(amountError)}
                              aria-describedby={problems.length > 0 ? errorId : undefined}
                              className="w-28 tabular-nums"
                              value={tier.amount}
                              onChange={(event) => edit({ amount: event.target.value })}
                            />
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Remove ${tierName.toLowerCase()}`}
                              onClick={() =>
                                update(index, {
                                  tiers: row.tiers.filter((other) => other.key !== tier.key),
                                })
                              }
                            >
                              <Trash2 aria-hidden="true" />
                            </Button>
                          </div>
                          {problems.length > 0 && (
                            <p
                              id={errorId}
                              role="alert"
                              className="text-xs font-medium text-destructive"
                            >
                              {problems.join(' · ')}
                            </p>
                          )}
                        </div>
                      );
                    })}
                    {tiersError && (
                      <p role="alert" className="text-xs font-medium text-destructive">
                        {tiersError}
                      </p>
                    )}
                    {row.tiers.length < MAX_TIERS && (
                      <div>
                        <Button
                          variant="outline"
                          size="sm"
                          aria-label={`Add a lower price for longer rentals to ${name.toLowerCase()}`}
                          onClick={() =>
                            update(index, {
                              tiers: [...row.tiers, { key: nextKey(), fromUnits: '', amount: '' }],
                            })
                          }
                        >
                          <Plus aria-hidden="true" />
                          Lower price for longer rentals
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </fieldset>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-xs text-muted-foreground">
          A rental is priced from the most specific rates that fit it: first those for its variant
          and branch, then its variant, then its branch, then the rates for everything. A fixed
          price cannot be combined with time-based rates for the same variant and branch.
        </p>
        <div className="flex gap-2">
          <Button
            variant="outline"
            disabled={saving}
            onClick={() =>
              restructure([
                ...rows,
                {
                  key: nextKey(),
                  variantId: '',
                  branchId: '',
                  // The first unit this scope does not have yet.
                  unit:
                    RATE_UNITS.find(
                      (unit) =>
                        unit !== 'FIXED' &&
                        !rows.some((row) => !row.variantId && !row.branchId && row.unit === unit),
                    ) ?? 'DAY',
                  amount: '',
                  tiers: [],
                },
              ])
            }
          >
            <Plus aria-hidden="true" />
            Add rate
          </Button>
          <Button disabled={saving || !dirty} onClick={() => void save()}>
            {saving && <Spinner />}
            Save rates
          </Button>
        </div>
      </div>
    </div>
  );
}

/** What the product costs to rent, per unit of time or per booking. */
export function RatesCard({ product }: { product: ProductDetail }) {
  const { can } = useAuth();
  const currency = useSession().tenant?.currency ?? '';
  const canManage = can('pricing.manage');
  const rates = useQuery({
    queryKey: queryKeys.pricing.rates(product.id),
    queryFn: ({ signal }) => api.pricing.rates(product.id, { signal }),
  });

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start gap-3 space-y-0">
        <CardIconTile icon={Tag} />
        <div className="flex min-w-48 flex-1 flex-col gap-0.5">
          <CardTitle className="text-base leading-tight">Rates</CardTitle>
          <CardDescription>
            What this product costs to rent. Peak times, discounts, and extras are set under
            Pricing.
          </CardDescription>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link href={`/app/pricing?tab=quote&product=${product.id}`}>
            <Calculator aria-hidden="true" />
            Get a quote
          </Link>
        </Button>
      </CardHeader>
      {!rates.data ? (
        rates.isPending ? (
          <RowsSkeleton label="Loading the rates" rows={3} />
        ) : (
          <ErrorState
            subject="the rates"
            error={rates.error}
            onRetry={() => void rates.refetch()}
            retrying={rates.isFetching}
          />
        )
      ) : canManage ? (
        <CardContent>
          <RatesEditor product={product} rates={rates.data} />
        </CardContent>
      ) : rates.data.length === 0 ? (
        <p className="px-5 pb-5 text-sm text-muted-foreground">
          No rates are set, so this product cannot be priced yet.
        </p>
      ) : (
        <RatesTable rates={rates.data} currency={currency} />
      )}
    </Card>
  );
}
