'use client';

import {
  DEFAULT_RENTAL_RULES,
  type DepositType,
  type LateFeeUnit,
  type RentalRuleSetInfo,
  type RentalRuleValues,
} from '@rentflow/types';
import { Alert, Button, Field, Input, Select, useToast } from '@rentflow/ui';
import { rentalRuleSetSchema } from '@rentflow/validation';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlarmClock,
  CalendarClock,
  Hourglass,
  Plus,
  Ruler,
  Trash2,
  Undo2,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { FormFooter } from '@/components/inventory/form-footer';
import { SubmitButton } from '@/components/submit-button';
import { api } from '@/lib/api';
import { useSession } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';
import { formatMoney } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';
import {
  DurationInput,
  durationMinutes,
  toDurationDraft,
  type DurationDraft,
} from './duration-input';
import { apiFieldErrors, issueErrors, wholeNumber, type FieldErrors } from './form-issues';
import { DEPOSIT_TYPE_LABELS, formatDuration } from './labels';
import {
  ScopeFields,
  scopeIds,
  scopeMissingMessage,
  toScopeDraft,
  type ScopeDraft,
} from './scope-fields';

type YesNo = '' | 'yes' | 'no';
type DurationField =
  | 'minDurationMinutes'
  | 'maxDurationMinutes'
  | 'durationStepMinutes'
  | 'minLeadMinutes'
  | 'preparationMinutes'
  | 'cleaningMinutes'
  | 'returnBufferMinutes'
  | 'lateFeeGraceMinutes';

const DURATION_FIELDS: readonly DurationField[] = [
  'minDurationMinutes',
  'maxDurationMinutes',
  'durationStepMinutes',
  'minLeadMinutes',
  'preparationMinutes',
  'cleaningMinutes',
  'returnBufferMinutes',
  'lateFeeGraceMinutes',
];
const MAX_TIERS = 6;

interface TierRow {
  /** Stable across edits, so inputs keep their focus when a row above is removed. */
  id: number;
  hoursBefore: string;
  refundPercent: string;
}

/** The form as it is typed. Empty text and empty choices mean "not set here". */
interface Draft {
  durations: Record<DurationField, DurationDraft>;
  maxAdvanceDays: string;
  withinBusinessHours: YesNo;
  depositType: '' | DepositType;
  depositValue: string;
  lateFeeUnit: '' | LateFeeUnit;
  lateFeeAmount: string;
  lateFeeCap: string;
  /** Whether refunds on cancelling are set here at all. */
  cancellation: 'unset' | 'set';
  tiers: TierRow[];
  extensionAllowed: YesNo;
}

const toYesNo = (value: boolean | null | undefined): YesNo =>
  value === null || value === undefined ? '' : value ? 'yes' : 'no';
const fromYesNo = (value: YesNo) => (value === '' ? null : value === 'yes');
const textOrNull = (value: string) => (value.trim() === '' ? null : value.trim());

function toDraft(values: RentalRuleValues | null): Draft {
  return {
    durations: Object.fromEntries(
      DURATION_FIELDS.map((field) => [field, toDurationDraft(values?.[field])]),
    ) as Record<DurationField, DurationDraft>,
    maxAdvanceDays: values?.maxAdvanceDays?.toString() ?? '',
    withinBusinessHours: toYesNo(values?.withinBusinessHours),
    depositType: values?.depositType ?? '',
    depositValue: values?.depositValue ?? '',
    lateFeeUnit: values?.lateFeeUnit ?? '',
    lateFeeAmount: values?.lateFeeAmount ?? '',
    lateFeeCap: values?.lateFeeCap ?? '',
    cancellation: values?.cancellationTiers ? 'set' : 'unset',
    tiers: (values?.cancellationTiers ?? []).map((tier, index) => ({
      id: index,
      hoursBefore: String(tier.hoursBefore),
      refundPercent: String(tier.refundPercent),
    })),
    extensionAllowed: toYesNo(values?.extensionAllowed),
  };
}

function toValues(draft: Draft) {
  const charged = draft.depositType === 'FIXED' || draft.depositType === 'PERCENT';
  return {
    ...(Object.fromEntries(
      DURATION_FIELDS.map((field) => [field, durationMinutes(draft.durations[field])]),
    ) as Record<DurationField, number | null>),
    maxAdvanceDays: wholeNumber(draft.maxAdvanceDays),
    withinBusinessHours: fromYesNo(draft.withinBusinessHours),
    depositType: draft.depositType || null,
    depositValue: charged ? textOrNull(draft.depositValue) : null,
    lateFeeUnit: draft.lateFeeUnit || null,
    lateFeeAmount: textOrNull(draft.lateFeeAmount),
    lateFeeCap: textOrNull(draft.lateFeeCap),
    cancellationTiers:
      draft.cancellation === 'set'
        ? draft.tiers.map((tier) => ({
            hoursBefore: wholeNumber(tier.hoursBefore) ?? Number.NaN,
            refundPercent: wholeNumber(tier.refundPercent) ?? Number.NaN,
          }))
        : null,
    extensionAllowed: fromYesNo(draft.extensionAllowed),
  };
}

const SECTION_ICONS: Record<string, LucideIcon> = {
  'Rental length': Ruler,
  'When a rental can be booked': CalendarClock,
  'Time kept free around a rental': Hourglass,
  Deposit: Wallet,
  'Late returns': AlarmClock,
  'Cancelling and extending': Undo2,
};

function Section({
  title,
  wide,
  children,
}: {
  title: string;
  /** On a page there is room for three columns; in a dialog there is not. */
  wide: boolean;
  children: ReactNode;
}) {
  const Icon = SECTION_ICONS[title];
  return (
    <fieldset className="min-w-0 rounded-xl border border-border bg-muted/20 p-4">
      <legend className="sr-only">{title}</legend>
      {/* The legend names the group; this visible heading repeats it with an icon. */}
      <div aria-hidden="true" className="mb-4 flex items-center gap-2.5 text-sm font-semibold">
        {Icon && (
          <span className="inline-flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Icon className="size-4" />
          </span>
        )}
        {title}
      </div>
      <div className={`grid items-start gap-4 sm:grid-cols-2 ${wide ? 'lg:grid-cols-3' : ''}`}>
        {children}
      </div>
    </fieldset>
  );
}

interface RentalRulesFormProps {
  /**
   * `default` edits the rules of the whole business, where an empty field uses
   * the standard value. `override` edits the rules of one category or product,
   * where an empty field follows the more general rules.
   */
  mode: 'default' | 'override';
  /** The saved rule set. Leave out when nothing has been saved for this scope yet. */
  ruleSet?: RentalRuleSetInfo;
  /** For a new override: the rule sets that exist, so none is replaced by accident. */
  existing?: readonly RentalRuleSetInfo[];
  canManage: boolean;
  /** Closes the surrounding dialog. Leave out when the form sits on a page. */
  onDone?: () => void;
}

/** One form for the business default and for every category or product override. */
export function RentalRulesForm({
  mode,
  ruleSet,
  existing = [],
  canManage,
  onDone,
}: RentalRulesFormProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const baseId = useId();
  const currency = useSession().tenant?.currency ?? '';
  const money = currency ? ` (${currency})` : '';
  const standard = mode === 'default';
  const choosingScope = mode === 'override' && !ruleSet;

  const [draft, setDraft] = useState(() => toDraft(ruleSet?.values ?? null));
  const [nextTierId, setNextTierId] = useState(draft.tiers.length);
  const [scope, setScope] = useState<ScopeDraft>(() => toScopeDraft(ruleSet, 'category'));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  /** Applies an edit and clears the messages of the fields it touches. */
  function change(patch: Partial<Draft>, ...fields: string[]) {
    setDraft((current) => ({ ...current, ...patch }));
    setMessage(null);
    setErrors((current) =>
      Object.fromEntries(
        Object.entries(current).filter(
          ([path]) => !fields.some((field) => path === field || path.startsWith(`${field}.`)),
        ),
      ),
    );
  }

  /** What to say under an empty field: the standard value, or nothing for an override. */
  const std = (text: string) => (standard ? `Standard: ${text}.` : undefined);
  const blank = (text: string) => (standard ? `Standard (${text})` : 'Follow the general rules');
  const D = DEFAULT_RENTAL_RULES;
  const stdDuration = (minutes: number | null, none: string) =>
    std(minutes === null || minutes === 0 ? none : formatDuration(minutes));

  function duration(field: DurationField, label: string, none: string, hint?: string) {
    const standardText = stdDuration(D[field], none);
    return (
      <DurationInput
        label={label}
        hint={[hint, standardText].filter(Boolean).join(' ') || undefined}
        error={errors[field]}
        value={draft.durations[field]}
        onChange={(value) => change({ durations: { ...draft.durations, [field]: value } }, field)}
      />
    );
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const ids = ruleSet
      ? { categoryId: ruleSet.category?.id ?? null, productId: ruleSet.product?.id ?? null }
      : standard
        ? { categoryId: null, productId: null }
        : scopeIds(scope);
    if (!ids) {
      setErrors({ scope: scopeMissingMessage(scope) });
      return;
    }
    if (
      choosingScope &&
      existing.some(
        (set) =>
          (set.category?.id ?? null) === ids.categoryId &&
          (set.product?.id ?? null) === ids.productId,
      )
    ) {
      setErrors({ scope: 'This already has its own rules. Edit them in the list instead.' });
      return;
    }
    const values = toValues(draft);
    if (!standard && Object.values(values).every((value) => value === null)) {
      setMessage('Set at least one rule. With nothing set, the general rules already apply.');
      return;
    }
    const parsed = rentalRuleSetSchema.safeParse({ ...ids, values });
    if (!parsed.success) {
      setErrors(
        issueErrors(parsed.error.issues, {
          prefix: 'values',
          formatLimit: (path, limit) =>
            (DURATION_FIELDS as readonly string[]).includes(path)
              ? formatDuration(limit)
              : limit.toLocaleString(),
        }),
      );
      setMessage('Some rules need attention. See the messages next to them.');
      return;
    }

    setSaving(true);
    setErrors({});
    setMessage(null);
    try {
      await api.rentalRules.save(parsed.data);
      toast({
        title: 'Rental rules saved',
        description: standard ? 'Business default' : (scope.name ?? undefined),
      });
      onDone?.();
      await queryClient.invalidateQueries({ queryKey: queryKeys.pricing.rentalRules });
    } catch (error) {
      setErrors(apiFieldErrors(error, 'values'));
      setMessage(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  const charged = draft.depositType === 'FIXED' || draft.depositType === 'PERCENT';
  const tiersError = errors.cancellationTiers;

  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-5">
      {message && <Alert variant="danger">{message}</Alert>}
      {choosingScope && (
        <ScopeFields
          value={scope}
          error={errors.scope}
          onChange={(next) => {
            setScope(next);
            setErrors(({ scope: _scope, ...rest }) => rest);
          }}
        />
      )}
      <p className="text-sm text-muted-foreground">
        {standard
          ? 'Anything left empty uses the standard value shown under it.'
          : 'Fill in only what differs. Anything left empty follows the category’s rules or the business default.'}
      </p>

      <fieldset disabled={!canManage || saving} className="flex min-w-0 flex-col gap-5">
        <legend className="sr-only">Rental rules</legend>

        <Section wide={!onDone} title="Rental length">
          {duration('minDurationMinutes', 'Shortest rental', 'none')}
          {duration('maxDurationMinutes', 'Longest rental', 'no limit')}
          {duration(
            'durationStepMinutes',
            'Rentals start and end in steps of',
            'none',
            'For example 30 minutes for bookings on the hour and half hour.',
          )}
        </Section>

        <Section wide={!onDone} title="When a rental can be booked">
          {duration('minLeadMinutes', 'Notice needed before a rental starts', 'none')}
          <Field
            label="Furthest ahead a rental can start (days)"
            hint={std(D.maxAdvanceDays === null ? 'no limit' : `${D.maxAdvanceDays} days`)}
            error={errors.maxAdvanceDays}
          >
            {(props) => (
              <Input
                type="number"
                min={1}
                step={1}
                {...props}
                value={draft.maxAdvanceDays}
                onChange={(event) =>
                  change({ maxAdvanceDays: event.target.value }, 'maxAdvanceDays')
                }
              />
            )}
          </Field>
          <Field
            label="Only within business hours"
            hint="The rental must start and end while the business is open."
            error={errors.withinBusinessHours}
          >
            {(props) => (
              <Select
                {...props}
                value={draft.withinBusinessHours}
                onChange={(event) =>
                  change(
                    { withinBusinessHours: event.target.value as YesNo },
                    'withinBusinessHours',
                  )
                }
              >
                <option value="">{blank(D.withinBusinessHours ? 'yes' : 'no')}</option>
                <option value="yes">Yes</option>
                <option value="no">No</option>
              </Select>
            )}
          </Field>
        </Section>

        <Section wide={!onDone} title="Time kept free around a rental">
          {duration('preparationMinutes', 'Preparation time before a rental', 'none')}
          {duration('cleaningMinutes', 'Cleaning time after a rental', 'none')}
          {duration(
            'returnBufferMinutes',
            'Extra time held after the due time',
            'none',
            'In case of a late return.',
          )}
        </Section>

        <Section wide={!onDone} title="Deposit">
          <Field label="Deposit" error={errors.depositType}>
            {(props) => (
              <Select
                {...props}
                value={draft.depositType}
                onChange={(event) =>
                  change(
                    { depositType: event.target.value as Draft['depositType'] },
                    'depositType',
                    'depositValue',
                  )
                }
              >
                <option value="">{blank(DEPOSIT_TYPE_LABELS[D.depositType].toLowerCase())}</option>
                {(Object.keys(DEPOSIT_TYPE_LABELS) as DepositType[]).map((type) => (
                  <option key={type} value={type}>
                    {DEPOSIT_TYPE_LABELS[type]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {charged && (
            <Field
              label={draft.depositType === 'PERCENT' ? 'Deposit (%)' : `Deposit per unit${money}`}
              hint="Held and returned after the rental. It is never counted as income."
              error={errors.depositValue}
            >
              {(props) => (
                <Input
                  autoComplete="off"
                  inputMode="decimal"
                  maxLength={12}
                  {...props}
                  value={draft.depositValue}
                  onChange={(event) => change({ depositValue: event.target.value }, 'depositValue')}
                />
              )}
            </Field>
          )}
        </Section>

        <Section wide={!onDone} title="Late returns">
          <Field
            label="Late fee charged per"
            hint="Set this and the amount together."
            error={errors.lateFeeUnit}
          >
            {(props) => (
              <Select
                {...props}
                value={draft.lateFeeUnit}
                onChange={(event) =>
                  change(
                    { lateFeeUnit: event.target.value as Draft['lateFeeUnit'] },
                    'lateFeeUnit',
                    'lateFeeAmount',
                  )
                }
              >
                <option value="">
                  {blank(Number(D.lateFeeAmount) === 0 ? 'no late fee' : `per ${D.lateFeeUnit}`)}
                </option>
                <option value="HOUR">Started hour late</option>
                <option value="DAY">Started day late</option>
              </Select>
            )}
          </Field>
          <Field
            label={`Late fee amount${money}`}
            hint="Per unit rented."
            error={errors.lateFeeAmount}
          >
            {(props) => (
              <Input
                autoComplete="off"
                inputMode="decimal"
                maxLength={12}
                {...props}
                value={draft.lateFeeAmount}
                onChange={(event) => change({ lateFeeAmount: event.target.value }, 'lateFeeAmount')}
              />
            )}
          </Field>
          <Field
            label={`Most a late fee can reach${money}`}
            hint={std(
              D.lateFeeCap === null ? 'no limit' : formatMoney(D.lateFeeCap, currency || 'PHP'),
            )}
            error={errors.lateFeeCap}
          >
            {(props) => (
              <Input
                autoComplete="off"
                inputMode="decimal"
                maxLength={12}
                {...props}
                value={draft.lateFeeCap}
                onChange={(event) => change({ lateFeeCap: event.target.value }, 'lateFeeCap')}
              />
            )}
          </Field>
          {duration(
            'lateFeeGraceMinutes',
            'Grace period before a late fee',
            'none',
            'How late a return can be at no charge.',
          )}
        </Section>

        <Section wide={!onDone} title="Cancelling and extending">
          <Field
            label="Refund when a booking is cancelled"
            error={draft.cancellation === 'unset' ? tiersError : undefined}
          >
            {(props) => (
              <Select
                {...props}
                value={draft.cancellation}
                onChange={(event) =>
                  change(
                    { cancellation: event.target.value as Draft['cancellation'] },
                    'cancellationTiers',
                  )
                }
              >
                <option value="unset">
                  {blank(D.cancellationTiers.length === 0 ? 'no refund once booked' : 'refunds')}
                </option>
                <option value="set">Set the refunds here</option>
              </Select>
            )}
          </Field>
          <Field label="Extending a rental" error={errors.extensionAllowed}>
            {(props) => (
              <Select
                {...props}
                value={draft.extensionAllowed}
                onChange={(event) =>
                  change({ extensionAllowed: event.target.value as YesNo }, 'extensionAllowed')
                }
              >
                <option value="">{blank(D.extensionAllowed ? 'allowed' : 'not allowed')}</option>
                <option value="yes">Allowed</option>
                <option value="no">Not allowed</option>
              </Select>
            )}
          </Field>
        </Section>

        {draft.cancellation === 'set' && (
          <div className="flex flex-col gap-3 rounded-md border border-border p-4">
            <p className="text-sm font-medium">Refunds by notice given</p>
            {draft.tiers.length === 0 && (
              <p className="text-sm text-muted-foreground">
                With no lines, nothing is refunded once a rental is booked.
              </p>
            )}
            {draft.tiers.map((tier, index) => {
              const id = `${baseId}-tier-${tier.id}`;
              const hoursError = errors[`cancellationTiers.${index}.hoursBefore`];
              const refundError = errors[`cancellationTiers.${index}.refundPercent`];
              const problems = [hoursError, refundError].filter(Boolean);
              const name = `Refund line ${index + 1}`;
              const edit = (patch: Partial<TierRow>) =>
                change(
                  {
                    tiers: draft.tiers.map((row) =>
                      row.id === tier.id ? { ...row, ...patch } : row,
                    ),
                  },
                  'cancellationTiers',
                );
              return (
                <div key={tier.id} className="flex flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="text-muted-foreground">Cancelled at least</span>
                    <Input
                      type="number"
                      min={0}
                      max={8760}
                      step={1}
                      aria-label={`${name}: hours before the start`}
                      aria-invalid={Boolean(hoursError)}
                      aria-describedby={problems.length > 0 ? `${id}-errors` : undefined}
                      className="w-20 tabular-nums"
                      value={tier.hoursBefore}
                      onChange={(event) => edit({ hoursBefore: event.target.value })}
                    />
                    <span className="text-muted-foreground">hours before the start:</span>
                    <Input
                      type="number"
                      min={0}
                      max={100}
                      step={1}
                      aria-label={`${name}: percent refunded`}
                      aria-invalid={Boolean(refundError)}
                      aria-describedby={problems.length > 0 ? `${id}-errors` : undefined}
                      className="w-20 tabular-nums"
                      value={tier.refundPercent}
                      onChange={(event) => edit({ refundPercent: event.target.value })}
                    />
                    <span className="text-muted-foreground">% refunded</span>
                    {canManage && (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove ${name.toLowerCase()}`}
                        onClick={() =>
                          change(
                            { tiers: draft.tiers.filter((row) => row.id !== tier.id) },
                            'cancellationTiers',
                          )
                        }
                      >
                        <Trash2 aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                  {problems.length > 0 && (
                    <p
                      id={`${id}-errors`}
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
            {canManage && draft.tiers.length < MAX_TIERS && (
              <div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    change(
                      {
                        tiers: [
                          ...draft.tiers,
                          { id: nextTierId, hoursBefore: '', refundPercent: '' },
                        ],
                      },
                      'cancellationTiers',
                    );
                    setNextTierId(nextTierId + 1);
                  }}
                >
                  <Plus aria-hidden="true" />
                  Add refund line
                </Button>
              </div>
            )}
          </div>
        )}
      </fieldset>

      {canManage &&
        (onDone ? (
          <FormFooter pending={saving} onCancel={onDone}>
            Save rules
          </FormFooter>
        ) : (
          <div className="flex justify-end">
            <SubmitButton pending={saving}>Save rules</SubmitButton>
          </div>
        ))}
    </form>
  );
}
