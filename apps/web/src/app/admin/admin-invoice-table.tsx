'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { InvoiceInfo, SubscriptionPaymentMethod } from '@rentflow/types';
import { Alert, Button, Dialog, Field, Input, Select, Textarea, useToast } from '@rentflow/ui';
import {
  recordPaymentSchema,
  voidInvoiceSchema,
  type RecordPaymentInput,
} from '@rentflow/validation';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { InvoiceTable } from '@/components/billing/invoice-table';
import { PAYMENT_METHOD_LABELS } from '@/components/billing/status-badges';
import { SubmitButton } from '@/components/submit-button';
import { api } from '@/lib/api';
import { reportFormError } from '@/lib/errors';
import { formatMoney, localInputToIso, toLocalInputValue } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';

const METHODS: readonly SubscriptionPaymentMethod[] = ['BANK_TRANSFER', 'CASH', 'GATEWAY', 'OTHER'];

// The input holds local wall-clock time; the API takes an ISO timestamp.
const paymentFormSchema = recordPaymentSchema.extend({
  receivedAt: z
    .string()
    .min(1, 'Choose when the payment was received')
    .transform(localInputToIso)
    .pipe(z.iso.datetime('Choose a valid date and time')),
});

interface InvoiceFormProps {
  invoice: InvoiceInfo;
  onDone: () => void;
}

function RecordPaymentForm({ invoice, onDone }: InvoiceFormProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  // Made once per opened dialog and reused on every retry, so a retry after an
  // unclear failure cannot record the payment twice.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [receivedNow] = useState(() => toLocalInputValue(new Date()));

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof paymentFormSchema>, unknown, RecordPaymentInput>({
    resolver: zodResolver(paymentFormSchema),
    defaultValues: {
      amount: invoice.balance,
      method: 'BANK_TRANSFER',
      reference: '',
      notes: '',
      receivedAt: receivedNow,
      idempotencyKey,
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const saved = await api.platform.invoices.recordPayment(invoice.id, values);
      toast({
        title: 'Payment recorded',
        description: `${formatMoney(values.amount, invoice.currency)} on invoice ${saved.number}`,
      });
      onDone();
      await queryClient.invalidateQueries({ queryKey: queryKeys.platform.all });
    } catch (error) {
      reportFormError(error, setError, {
        fields: ['amount', 'method', 'reference', 'notes', 'receivedAt'],
      });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field
          label={`Amount (${invoice.currency})`}
          hint={`Balance due: ${formatMoney(invoice.balance, invoice.currency)}`}
          error={errors.amount?.message}
        >
          {(control) => (
            <Input inputMode="decimal" autoComplete="off" {...control} {...register('amount')} />
          )}
        </Field>
        <Field label="Method" error={errors.method?.message}>
          {(control) => (
            <Select {...control} {...register('method')}>
              {METHODS.map((method) => (
                <option key={method} value={method}>
                  {PAYMENT_METHOD_LABELS[method]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Received at" hint="In your own time zone." error={errors.receivedAt?.message}>
          {(control) => <Input type="datetime-local" {...control} {...register('receivedAt')} />}
        </Field>
        <Field
          label="Reference"
          hint="Optional. For example a bank transaction number."
          error={errors.reference?.message}
        >
          {(control) => (
            <Input autoComplete="off" maxLength={120} {...control} {...register('reference')} />
          )}
        </Field>
      </div>
      <Field label="Notes" hint="Optional." error={errors.notes?.message}>
        {(control) => <Textarea rows={3} maxLength={500} {...control} {...register('notes')} />}
      </Field>
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onDone} disabled={isSubmitting}>
          Cancel
        </Button>
        <SubmitButton pending={isSubmitting}>Record payment</SubmitButton>
      </div>
    </form>
  );
}

function VoidInvoiceForm({ invoice, onDone }: InvoiceFormProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(voidInvoiceSchema), defaultValues: { reason: '' } });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const saved = await api.platform.invoices.void(invoice.id, values);
      toast({ title: 'Invoice voided', description: saved.number });
      onDone();
      await queryClient.invalidateQueries({ queryKey: queryKeys.platform.all });
    } catch (error) {
      reportFormError(error, setError, { fields: ['reason'] });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <Field label="Reason" error={errors.reason?.message}>
        {(control) => <Textarea rows={3} maxLength={300} {...control} {...register('reason')} />}
      </Field>
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onDone} disabled={isSubmitting}>
          Cancel
        </Button>
        <SubmitButton pending={isSubmitting} variant="destructive">
          Void invoice
        </SubmitButton>
      </div>
    </form>
  );
}

type Action = { type: 'pay' | 'void'; invoice: InvoiceInfo };

interface AdminInvoiceTableProps {
  invoices: readonly InvoiceInfo[];
  /** Adds a column linking to the business. Leave off on the business's own page. */
  showTenant?: boolean;
  stale?: boolean;
}

/** Invoices with the actions a platform administrator can take on open ones. */
export function AdminInvoiceTable({ invoices, showTenant = false, stale }: AdminInvoiceTableProps) {
  const [action, setAction] = useState<Action | null>(null);
  const close = () => setAction(null);

  return (
    <>
      <InvoiceTable
        invoices={invoices}
        // Platform screens show dates in the administrator's own time zone.
        timezone={undefined}
        showTenant={showTenant}
        stale={stale}
        rowActions={(invoice) =>
          invoice.status === 'OPEN' && (
            <>
              <Button
                variant="outline"
                size="sm"
                aria-label={`Record a payment on invoice ${invoice.number}`}
                onClick={() => setAction({ type: 'pay', invoice })}
              >
                Record payment
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="text-destructive"
                aria-label={`Void invoice ${invoice.number}`}
                onClick={() => setAction({ type: 'void', invoice })}
              >
                Void
              </Button>
            </>
          )
        }
      />

      <Dialog
        open={action?.type === 'pay'}
        onClose={close}
        size="lg"
        title="Record payment"
        description={action && `Invoice ${action.invoice.number} · ${action.invoice.tenant.name}`}
      >
        {action?.type === 'pay' && <RecordPaymentForm invoice={action.invoice} onDone={close} />}
      </Dialog>

      <Dialog
        open={action?.type === 'void'}
        onClose={close}
        title="Void this invoice?"
        description={
          action &&
          `Invoice ${action.invoice.number} for ${action.invoice.tenant.name} will no longer be owed. This cannot be undone.`
        }
      >
        {action?.type === 'void' && <VoidInvoiceForm invoice={action.invoice} onDone={close} />}
      </Dialog>
    </>
  );
}
