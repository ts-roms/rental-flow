'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  MANUAL_PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_TARGET_LABELS,
  VERIFIED_PAYMENT_METHODS,
  type BookingFinance,
  type PaymentInfo,
  type PaymentTarget,
} from '@rentflow/types';
import {
  Alert,
  Button,
  Checkbox,
  Dialog,
  Field,
  Input,
  Select,
  Textarea,
  useToast,
} from '@rentflow/ui';
import {
  depositDeductSchema,
  paymentCreateSchema,
  paymentRejectSchema,
  paymentVerifySchema,
  refundCreateSchema,
  type DepositDeductBody,
  type PaymentCreateBody,
  type PaymentRejectInput,
  type RefundCreateBody,
} from '@rentflow/validation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { useForm } from 'react-hook-form';
import { FormFooter } from '@/components/inventory/form-footer';
import { apiFieldErrors, issueErrors, type FieldErrors } from '@/components/pricing/form-issues';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { errorMessage, reportFormError } from '@/lib/errors';
import { formatDateTime, formatMoney } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';
import { chargeLabel, targetLabel } from './labels';
import { centsOf, fromCents, toCents } from './money';
import { useFinanceChanged } from './use-finance-changed';
import { useIdempotencyKey } from './use-idempotency-key';

type ManualMethod = (typeof MANUAL_PAYMENT_METHODS)[number];

const AMOUNT_HINT = 'Such as 1500 or 1500.50.';

/** Something a booking still owes money for. */
interface OwedTarget {
  key: string;
  targetType: PaymentTarget;
  chargeId?: string;
  label: string;
  /** Still owed, in centavos. */
  owed: number;
}

/**
 * What can still be paid, in the order the server applies money when it is
 * not told otherwise: the rental charges, the deposit, then extra charges.
 */
function owedTargets(finance: BookingFinance, { deposit }: { deposit: boolean }): OwedTarget[] {
  const targets: OwedTarget[] = [
    {
      key: 'BOOKING',
      targetType: 'BOOKING',
      label: PAYMENT_TARGET_LABELS.BOOKING,
      owed: centsOf(finance.charges.outstanding),
    },
  ];
  if (deposit) {
    targets.push({
      key: 'DEPOSIT',
      targetType: 'DEPOSIT',
      label: PAYMENT_TARGET_LABELS.DEPOSIT,
      owed: centsOf(finance.deposit.outstanding),
    });
  }
  for (const charge of finance.extraCharges) {
    targets.push({
      key: `CHARGE:${charge.id}`,
      targetType: 'CHARGE',
      chargeId: charge.id,
      label: chargeLabel(charge),
      owed: centsOf(charge.outstanding),
    });
  }
  return targets.filter((target) => target.owed > 0);
}

/** A refused request: the API's explanation, and any detail not shown next to a field. */
function Refused({
  title,
  error,
  shown,
}: {
  title: string;
  error: unknown;
  /** Field paths whose messages already appear beside their fields. */
  shown: readonly string[];
}) {
  const others = Object.entries(apiFieldErrors(error)).filter(([path]) => !shown.includes(path));
  return (
    <Alert variant="danger" title={title}>
      <p>{errorMessage(error)}</p>
      {others.length > 0 && (
        <ul className="mt-1 list-disc pl-5">
          {others.map(([path, message]) => (
            <li key={path}>{message}</li>
          ))}
        </ul>
      )}
    </Alert>
  );
}

function MethodOptions() {
  return MANUAL_PAYMENT_METHODS.map((method) => (
    <option key={method} value={method}>
      {PAYMENT_METHOD_LABELS[method]}
    </option>
  ));
}

// --- Take payment ----------------------------------------------------------------------

function TakePaymentForm({ finance, onDone }: { finance: BookingFinance; onDone: () => void }) {
  const { can } = useAuth();
  const { toast } = useToast();
  const changed = useFinanceChanged();
  const keyFor = useIdempotencyKey();
  const baseId = useId();
  const money = (amount: string) => formatMoney(amount, finance.currency);
  const targets = owedTargets(finance, { deposit: true });
  const totalOwed = centsOf(finance.totalOutstanding);

  const [amount, setAmount] = useState(finance.totalOutstanding);
  const [method, setMethod] = useState<ManualMethod>('CASH');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [verified, setVerified] = useState(false);
  const [split, setSplit] = useState(false);
  const [parts, setParts] = useState<Readonly<Record<string, string>>>({});
  const [errors, setErrors] = useState<FieldErrors>({});

  const record = useMutation({
    mutationFn: (body: PaymentCreateBody) => api.payments.record(body, keyFor(body)),
    onSuccess: (payment) => {
      toast({
        title:
          payment.status === 'PENDING'
            ? 'Payment recorded, awaiting confirmation'
            : 'Payment recorded',
        description: `${money(payment.amount)} · ${finance.booking.reference}`,
      });
      changed();
      onDone();
    },
    onError: (error) => {
      const found = apiFieldErrors(error);
      setErrors(
        Object.fromEntries(
          Object.entries(found).filter(([path]) => ['amount', 'reference', 'note'].includes(path)),
        ),
      );
    },
  });

  const needsCheck = VERIFIED_PAYMENT_METHODS.includes(method);
  const mayVerify = can('payments.verify');
  const partsTotal = targets.reduce(
    (sum, target) => sum + (toCents(parts[target.key] ?? '') ?? 0),
    0,
  );
  const amountCents = toCents(amount);

  /** Spreads the amount over what is owed in the server's own order, as a starting point. */
  function startSplit(on: boolean) {
    setSplit(on);
    setErrors({});
    if (!on) return;
    let left = Math.min(amountCents ?? 0, totalOwed);
    const next: Record<string, string> = {};
    for (const target of targets) {
      const share = Math.min(left, target.owed);
      next[target.key] = share > 0 ? fromCents(share) : '';
      left -= share;
    }
    setParts(next);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    record.reset();
    const chosen = split ? targets.filter((target) => (parts[target.key] ?? '').trim() !== '') : [];
    const body: PaymentCreateBody = {
      bookingId: finance.booking.id,
      method,
      amount: amount.trim(),
      reference,
      note,
      verified: needsCheck && mayVerify && verified,
      ...(split && {
        allocations: chosen.map((target) => ({
          targetType: target.targetType,
          ...(target.chargeId && { chargeId: target.chargeId }),
          amount: (parts[target.key] ?? '').trim(),
        })),
      }),
    };
    const found: Record<string, string> = {};
    const parsed = paymentCreateSchema.safeParse(body);
    if (!parsed.success) {
      // "allocations.1.amount" names a position among the parts sent; the form keys them by target.
      for (const [path, message] of Object.entries(issueErrors(parsed.error.issues))) {
        const match = /^allocations\.(\d+)\./.exec(path);
        const target = match ? chosen[Number(match[1])] : undefined;
        found[target ? `part.${target.key}` : path] ??= message;
      }
      if (split && chosen.length === 0) found.allocations = 'Enter how much goes to each';
    }
    const sent = toCents(body.amount);
    if (sent !== null && sent > totalOwed) {
      found.amount ??= `Only ${money(finance.totalOutstanding)} is still owed`;
    }
    for (const target of chosen) {
      const part = toCents(parts[target.key] ?? '');
      if (part !== null && part > target.owed) {
        found[`part.${target.key}`] ??= `Only ${money(fromCents(target.owed))} is still owed here`;
      }
    }
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    record.mutate(body);
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {record.isError && (
        <Refused
          title="The payment was not recorded"
          error={record.error}
          shown={Object.keys(errors)}
        />
      )}
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field
          label={`Amount (${finance.currency})`}
          hint={`${money(finance.totalOutstanding)} is still owed. ${AMOUNT_HINT}`}
          error={errors.amount}
        >
          {(props) => (
            <Input
              inputMode="decimal"
              maxLength={12}
              autoComplete="off"
              {...props}
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
          )}
        </Field>
        <Field label="How it was paid" error={errors.method}>
          {(props) => (
            <Select
              {...props}
              value={method}
              onChange={(event) => {
                const next = MANUAL_PAYMENT_METHODS.find((value) => value === event.target.value);
                if (next) setMethod(next);
              }}
            >
              <MethodOptions />
            </Select>
          )}
        </Field>
      </div>

      {needsCheck &&
        (mayVerify ? (
          <div className="flex items-start gap-3">
            <Checkbox
              id={`${baseId}-verified`}
              className="mt-0.5"
              checked={verified}
              onChange={(event) => setVerified(event.target.checked)}
            />
            <label htmlFor={`${baseId}-verified`} className="text-sm">
              <span className="font-medium">Already checked against the statement</span>
              <span className="block text-muted-foreground">
                Tick this only if you have seen the money arrive in the bank or wallet account. Left
                unticked, the payment waits as awaiting confirmation and is not counted as paid.
              </span>
            </label>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            A {PAYMENT_METHOD_LABELS[method].toLowerCase()} payment waits as awaiting confirmation,
            and is not counted as paid, until someone who verifies payments checks it against the
            statement.
          </p>
        ))}

      <Field
        label="Reference (optional)"
        hint="A transfer reference or terminal slip number."
        error={errors.reference}
      >
        {(props) => (
          <Input
            maxLength={80}
            autoComplete="off"
            {...props}
            value={reference}
            onChange={(event) => setReference(event.target.value)}
          />
        )}
      </Field>
      <Field label="Note (optional)" error={errors.note}>
        {(props) => (
          <Textarea
            rows={2}
            maxLength={300}
            {...props}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        )}
      </Field>

      <div className="flex flex-col gap-3 rounded-md border border-border p-3">
        <div className="flex items-start gap-3">
          <Checkbox
            id={`${baseId}-split`}
            className="mt-0.5"
            checked={split}
            onChange={(event) => startSplit(event.target.checked)}
          />
          <label htmlFor={`${baseId}-split`} className="text-sm">
            <span className="font-medium">Choose what this pays for</span>
            <span className="block text-muted-foreground">
              Left unticked, the money goes to the rental charges first, then the deposit, then
              extra charges.
            </span>
          </label>
        </div>
        {split && (
          <>
            {targets.map((target) => (
              <Field
                key={target.key}
                label={target.label}
                hint={`${money(fromCents(target.owed))} still owed. Leave empty to pay none of it.`}
                error={errors[`part.${target.key}`]}
              >
                {(props) => (
                  <Input
                    inputMode="decimal"
                    maxLength={12}
                    autoComplete="off"
                    {...props}
                    value={parts[target.key] ?? ''}
                    onChange={(event) =>
                      setParts((current) => ({ ...current, [target.key]: event.target.value }))
                    }
                  />
                )}
              </Field>
            ))}
            <p
              role="status"
              className={`text-sm ${errors.allocations ? 'font-medium text-destructive' : 'text-muted-foreground'}`}
            >
              {errors.allocations ? `${errors.allocations}. ` : ''}
              The parts add up to {money(fromCents(partsTotal))}
              {amountCents !== null && ` of ${money(fromCents(amountCents))}`}.
            </p>
          </>
        )}
      </div>

      <FormFooter pending={record.isPending} onCancel={onDone}>
        Record payment
      </FormFooter>
    </form>
  );
}

/** Records money a customer handed over for a booking. */
export function TakePaymentDialog({
  finance,
  open,
  onClose,
}: {
  finance: BookingFinance;
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Take payment for ${finance.booking.reference}`}
      description={`From ${finance.customer.displayName}. Record money only once you have it.`}
    >
      {open && <TakePaymentForm finance={finance} onDone={onClose} />}
    </Dialog>
  );
}

// --- Verify and reject -----------------------------------------------------------------

const describePayment = (payment: PaymentInfo) =>
  `${formatMoney(payment.amount, payment.currency)} by ${PAYMENT_METHOD_LABELS[payment.method].toLowerCase()} for ${payment.booking.reference}${payment.reference ? `, reference ${payment.reference}` : ''}`;

function VerifyForm({ payment, onDone }: { payment: PaymentInfo; onDone: () => void }) {
  const { toast } = useToast();
  const changed = useFinanceChanged();
  const [reference, setReference] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const verify = useMutation({
    mutationFn: (body: { reference?: string }) => api.payments.verify(payment.id, body),
    onSuccess: (result) => {
      toast({
        title: 'Payment verified',
        description: `${formatMoney(result.amount, result.currency)} · ${result.booking.reference}`,
      });
      changed();
      onDone();
    },
    onError: (error) => setErrors(apiFieldErrors(error)),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    verify.reset();
    const parsed = paymentVerifySchema.safeParse({ reference: reference.trim() || undefined });
    if (!parsed.success) {
      setErrors(issueErrors(parsed.error.issues));
      return;
    }
    setErrors({});
    verify.mutate(parsed.data.reference ? { reference: parsed.data.reference } : {});
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {verify.isError && !errors.reference && (
        <Alert variant="danger" title="The payment was not verified">
          {errorMessage(verify.error)}
        </Alert>
      )}
      <Field
        label="Reference on the statement (optional)"
        hint="Fill this in only if it differs from the reference recorded with the payment."
        error={errors.reference}
      >
        {(props) => (
          <Input
            maxLength={80}
            autoComplete="off"
            {...props}
            value={reference}
            onChange={(event) => setReference(event.target.value)}
          />
        )}
      </Field>
      <p className="text-xs text-muted-foreground">
        Once verified, the payment counts as paid and your name is recorded with it. This cannot be
        undone; money given back afterwards is recorded as a refund.
      </p>
      <FormFooter pending={verify.isPending} onCancel={onDone}>
        Verify payment
      </FormFooter>
    </form>
  );
}

/** Confirms that a bank transfer or e-wallet payment has arrived. */
export function VerifyDialog({
  payment,
  onClose,
}: {
  payment: PaymentInfo | null;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={payment !== null}
      onClose={onClose}
      title="Has this money arrived?"
      description={
        payment
          ? `${describePayment(payment)}. Check the bank or wallet statement before you verify it.`
          : undefined
      }
    >
      {payment && <VerifyForm payment={payment} onDone={onClose} />}
    </Dialog>
  );
}

function RejectForm({ payment, onDone }: { payment: PaymentInfo; onDone: () => void }) {
  const { toast } = useToast();
  const changed = useFinanceChanged();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<PaymentRejectInput>({
    resolver: zodResolver(paymentRejectSchema),
    defaultValues: { reason: '' },
  });
  const onSubmit = handleSubmit(async (values) => {
    try {
      const result = await api.payments.reject(payment.id, values);
      toast({
        title: 'Payment rejected',
        description: `${formatMoney(result.amount, result.currency)} · ${result.booking.reference}`,
      });
      changed();
      onDone();
    } catch (error) {
      reportFormError(error, setError, { fields: ['reason'] });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <Field
        label="Reason"
        hint="For example, no such transfer on the statement. Kept with the payment."
        error={errors.reason?.message}
      >
        {(props) => <Textarea rows={3} maxLength={300} {...props} {...register('reason')} />}
      </Field>
      <FormFooter pending={isSubmitting} onCancel={onDone} destructive>
        Reject payment
      </FormFooter>
    </form>
  );
}

/** Marks a payment that never arrived as failed. */
export function RejectDialog({
  payment,
  onClose,
}: {
  payment: PaymentInfo | null;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={payment !== null}
      onClose={onClose}
      title="Reject this payment?"
      description={
        payment
          ? `${describePayment(payment)}. It is marked as failed and the booking still owes the money. This cannot be undone.`
          : undefined
      }
    >
      {payment && <RejectForm payment={payment} onDone={onClose} />}
    </Dialog>
  );
}

// --- Refund ----------------------------------------------------------------------------

interface RefundOption {
  key: string;
  label: string;
  targetType: PaymentTarget;
  chargeId?: string;
  /** Absent for a deposit paid back without naming the payment it came in with. */
  payment?: PaymentInfo;
  /** The most that can be paid back, in centavos. */
  max: number;
}

/** What may be paid back: each part of each refundable payment, and the deposit held. */
function refundOptions(finance: BookingFinance, paymentId: string | undefined): RefundOption[] {
  const held = centsOf(finance.deposit.held);
  const options: RefundOption[] = [];
  for (const payment of finance.payments) {
    if (paymentId && payment.id !== paymentId) continue;
    // Online payments go back through the gateway, which has no staff screen yet.
    if (payment.method === 'ONLINE' || !payment.actions.includes('refund')) continue;
    const when = formatDateTime(payment.receivedAt ?? payment.createdAt, payment.timezone);
    for (const part of payment.allocations) {
      const left = centsOf(part.amount) - centsOf(part.refunded);
      const max = part.targetType === 'DEPOSIT' ? Math.min(left, held) : left;
      if (max <= 0) continue;
      options.push({
        key: part.id,
        label: `${targetLabel(part.targetType, part.charge)}, from the ${PAYMENT_METHOD_LABELS[payment.method].toLowerCase()} payment of ${when}`,
        targetType: part.targetType,
        ...(part.charge && { chargeId: part.charge.id }),
        payment,
        max,
      });
    }
  }
  if (!paymentId && held > 0) {
    options.push({
      key: 'deposit',
      label: 'Security deposit held, without naming a payment',
      targetType: 'DEPOSIT',
      max: held,
    });
  }
  return options;
}

function RefundForm({
  finance,
  paymentId,
  onDone,
}: {
  finance: BookingFinance;
  paymentId: string | undefined;
  onDone: () => void;
}) {
  const { toast } = useToast();
  const changed = useFinanceChanged();
  const keyFor = useIdempotencyKey();
  const money = (amount: string) => formatMoney(amount, finance.currency);
  const options = refundOptions(finance, paymentId);
  const first = options[0];

  const [optionKey, setOptionKey] = useState(first?.key ?? '');
  const [amount, setAmount] = useState(first ? fromCents(first.max) : '');
  // Empty means "the way it was paid", which the server works out from the payment.
  const [method, setMethod] = useState<ManualMethod | ''>(first?.payment ? '' : 'CASH');
  const [reason, setReason] = useState('');
  const [reference, setReference] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});

  const refund = useMutation({
    mutationFn: (body: RefundCreateBody) => api.refunds.create(body, keyFor(body)),
    onSuccess: (result) => {
      toast({
        title: result.status === 'PENDING' ? 'Refund started' : 'Refund recorded',
        description: `${money(result.amount)} · ${finance.booking.reference}`,
      });
      changed();
      onDone();
    },
    onError: (error) => {
      const found = apiFieldErrors(error);
      setErrors(
        Object.fromEntries(
          Object.entries(found).filter(([path]) =>
            ['amount', 'method', 'reason', 'reference'].includes(path),
          ),
        ),
      );
    },
  });

  const option = options.find((candidate) => candidate.key === optionKey);
  if (!option) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">
          Nothing can be paid back here. Every payment has been refunded in full, and no deposit is
          held.
        </p>
        <div className="flex justify-end">
          <Button variant="outline" onClick={onDone}>
            Close
          </Button>
        </div>
      </div>
    );
  }

  function choose(key: string) {
    const next = options.find((candidate) => candidate.key === key);
    if (!next) return;
    setOptionKey(key);
    setAmount(fromCents(next.max));
    setMethod(next.payment ? '' : 'CASH');
    setErrors({});
  }

  function submit(event: FormEvent, chosen: RefundOption) {
    event.preventDefault();
    refund.reset();
    const body: RefundCreateBody = {
      bookingId: finance.booking.id,
      targetType: chosen.targetType,
      ...(chosen.chargeId && { chargeId: chosen.chargeId }),
      ...(chosen.payment && { paymentId: chosen.payment.id }),
      amount: amount.trim(),
      ...(method && { method }),
      reason,
      reference,
    };
    const parsed = refundCreateSchema.safeParse(body);
    const found: Record<string, string> = parsed.success
      ? {}
      : { ...issueErrors(parsed.error.issues) };
    const sent = toCents(body.amount);
    if (sent !== null && sent > chosen.max) {
      found.amount ??= `At most ${money(fromCents(chosen.max))} can be paid back here`;
    }
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    refund.mutate(body);
  }

  return (
    <form onSubmit={(event) => submit(event, option)} noValidate className="flex flex-col gap-4">
      {refund.isError && (
        <Refused
          title="The refund was not recorded"
          error={refund.error}
          shown={Object.keys(errors)}
        />
      )}
      {finance.cancellation && (
        <Alert variant="info" title="What the cancellation terms suggest">
          Giving back {money(finance.cancellation.suggestedRefund)} (
          {finance.cancellation.refundPercent}%) of the rental charges paid. This is a suggestion;
          you decide the amount.
        </Alert>
      )}
      <Field
        label="What to pay back"
        error={errors.targetType ?? errors.paymentId ?? errors.chargeId}
      >
        {(props) => (
          <Select {...props} value={optionKey} onChange={(event) => choose(event.target.value)}>
            {options.map((candidate) => (
              <option key={candidate.key} value={candidate.key}>
                {candidate.label} (up to {money(fromCents(candidate.max))})
              </option>
            ))}
          </Select>
        )}
      </Field>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field
          label={`Amount (${finance.currency})`}
          hint={`Up to ${money(fromCents(option.max))}. ${AMOUNT_HINT}`}
          error={errors.amount}
        >
          {(props) => (
            <Input
              inputMode="decimal"
              maxLength={12}
              autoComplete="off"
              {...props}
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
          )}
        </Field>
        <Field label="How it is paid back" error={errors.method}>
          {(props) => (
            <Select
              {...props}
              value={method}
              onChange={(event) =>
                setMethod(
                  MANUAL_PAYMENT_METHODS.find((value) => value === event.target.value) ??
                    (option.payment ? '' : 'CASH'),
                )
              }
            >
              {option.payment && (
                <option value="">
                  The way it was paid ({PAYMENT_METHOD_LABELS[option.payment.method]})
                </option>
              )}
              <MethodOptions />
            </Select>
          )}
        </Field>
      </div>
      <Field label="Reason" hint="Kept with the refund." error={errors.reason}>
        {(props) => (
          <Textarea
            rows={2}
            maxLength={300}
            {...props}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        )}
      </Field>
      <Field
        label="Reference (optional)"
        hint="For example the reference of the transfer that sent the money back."
        error={errors.reference}
      >
        {(props) => (
          <Input
            maxLength={80}
            autoComplete="off"
            {...props}
            value={reference}
            onChange={(event) => setReference(event.target.value)}
          />
        )}
      </Field>
      <p className="text-xs text-muted-foreground">
        Record a refund only when the money is handed or sent back. A refund cannot be undone.
      </p>
      <FormFooter pending={refund.isPending} onCancel={onDone}>
        Record refund
      </FormFooter>
    </form>
  );
}

/** What the refund dialog starts from: one payment, or everything that can be paid back. */
export interface RefundRequest {
  paymentId?: string;
}

/** Pays back part of a payment, or the deposit held. */
export function RefundDialog({
  finance,
  request,
  onClose,
}: {
  finance: BookingFinance;
  /** Null keeps the dialog closed. */
  request: RefundRequest | null;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={request !== null}
      onClose={onClose}
      title={`Refund for ${finance.booking.reference}`}
      description={`Money going back to ${finance.customer.displayName}.`}
    >
      {request && <RefundForm finance={finance} paymentId={request.paymentId} onDone={onClose} />}
    </Dialog>
  );
}

// --- Use the deposit -------------------------------------------------------------------

function DeductForm({ finance, onDone }: { finance: BookingFinance; onDone: () => void }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const changed = useFinanceChanged();
  const keyFor = useIdempotencyKey();
  const money = (amount: string) => formatMoney(amount, finance.currency);
  const held = centsOf(finance.deposit.held);
  const targets = owedTargets(finance, { deposit: false });
  const first = targets[0];
  const most = (target: OwedTarget) => Math.min(held, target.owed);

  const [targetKey, setTargetKey] = useState(first?.key ?? '');
  const [amount, setAmount] = useState(first ? fromCents(most(first)) : '');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});

  const deduct = useMutation({
    mutationFn: (body: DepositDeductBody) =>
      api.payments.deductDeposit(finance.booking.id, body, keyFor(body)),
    onSuccess: (result, body) => {
      toast({
        title: 'Deposit used',
        description: `${money(body.amount)} · ${finance.booking.reference}`,
      });
      queryClient.setQueryData(queryKeys.bookings.finance(result.booking.id), result);
      changed();
      onDone();
    },
    onError: (error) => {
      const found = apiFieldErrors(error);
      setErrors(
        Object.fromEntries(
          Object.entries(found).filter(([path]) => ['amount', 'reason'].includes(path)),
        ),
      );
    },
  });

  const target = targets.find((candidate) => candidate.key === targetKey);
  if (!target) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">
          Nothing is owed that the deposit could pay for.
        </p>
        <div className="flex justify-end">
          <Button variant="outline" onClick={onDone}>
            Close
          </Button>
        </div>
      </div>
    );
  }

  function choose(key: string) {
    const next = targets.find((candidate) => candidate.key === key);
    if (!next) return;
    setTargetKey(key);
    setAmount(fromCents(most(next)));
    setErrors({});
  }

  function submit(event: FormEvent, chosen: OwedTarget) {
    event.preventDefault();
    deduct.reset();
    const body: DepositDeductBody = {
      amount: amount.trim(),
      ...(chosen.chargeId && { chargeId: chosen.chargeId }),
      reason,
    };
    const parsed = depositDeductSchema.safeParse(body);
    const found: Record<string, string> = parsed.success
      ? {}
      : { ...issueErrors(parsed.error.issues) };
    const sent = toCents(body.amount);
    if (sent !== null && sent > most(chosen)) {
      found.amount ??= `At most ${money(fromCents(most(chosen)))} can be used here`;
    }
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    deduct.mutate(body);
  }

  return (
    <form onSubmit={(event) => submit(event, target)} noValidate className="flex flex-col gap-4">
      {deduct.isError && (
        <Refused
          title="The deposit was not used"
          error={deduct.error}
          shown={Object.keys(errors)}
        />
      )}
      <Field label="What the deposit pays for" error={errors.chargeId}>
        {(props) => (
          <Select {...props} value={targetKey} onChange={(event) => choose(event.target.value)}>
            {targets.map((candidate) => (
              <option key={candidate.key} value={candidate.key}>
                {candidate.label} ({money(fromCents(candidate.owed))} still owed)
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field
        label={`Amount (${finance.currency})`}
        hint={`${money(finance.deposit.held)} is held. Up to ${money(fromCents(most(target)))} can be used here.`}
        error={errors.amount}
      >
        {(props) => (
          <Input
            inputMode="decimal"
            maxLength={12}
            autoComplete="off"
            {...props}
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
        )}
      </Field>
      <Field label="Reason" hint="Kept in the deposit’s history." error={errors.reason}>
        {(props) => (
          <Textarea
            rows={2}
            maxLength={300}
            {...props}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        )}
      </Field>
      <p className="text-xs text-muted-foreground">
        The amount stops being money owed back to the customer and pays what they owe instead. This
        cannot be undone.
      </p>
      <FormFooter pending={deduct.isPending} onCancel={onDone}>
        Use deposit
      </FormFooter>
    </form>
  );
}

/** Pays something the customer owes out of the deposit held for them. */
export function DeductDepositDialog({
  finance,
  open,
  onClose,
}: {
  finance: BookingFinance;
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Use the deposit of ${finance.booking.reference}`}
      description={`Keep part of ${finance.customer.displayName}’s deposit to pay what they owe.`}
    >
      {open && <DeductForm finance={finance} onDone={onClose} />}
    </Dialog>
  );
}
