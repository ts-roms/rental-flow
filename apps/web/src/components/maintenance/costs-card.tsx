'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { MaintenanceCostInfo, WorkOrderDetail } from '@rentflow/types';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  Field,
  Input,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useToast,
} from '@rentflow/ui';
import { maintenanceCostSchema, type MaintenanceCostInput } from '@rentflow/validation';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { SubmitButton } from '@/components/submit-button';
import { api } from '@/lib/api';
import { errorMessage, reportFormError } from '@/lib/errors';
import { formatDateTime, formatMoney } from '@/lib/format';
import { COST_TYPE_LABELS, COST_TYPES } from './labels';
import { useMaintenanceChanged } from './use-maintenance';
import { useWorkOrderSaved } from './work-order-actions';

function AddCostForm({ order }: { order: WorkOrderDetail }) {
  const { toast } = useToast();
  const saved = useWorkOrderSaved();
  const changed = useMaintenanceChanged();
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof maintenanceCostSchema>, unknown, MaintenanceCostInput>({
    resolver: zodResolver(maintenanceCostSchema),
    defaultValues: { type: 'PARTS', description: '', amount: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const result = await api.maintenance.workOrders.addCost(order.id, values);
      toast({
        title: 'Cost added',
        description: `${values.description} · ${formatMoney(values.amount, order.currency)}`,
      });
      saved(result, { calendar: false });
      reset({ type: values.type, description: '', amount: '' });
    } catch (error) {
      reportFormError(error, setError, { fields: ['type', 'description', 'amount'] });
      changed({ calendar: false });
    }
  });

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      aria-label="Add a cost"
      className="flex flex-col gap-3 border-t border-border p-5"
    >
      <h3 className="text-sm font-semibold">Add a cost</h3>
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <div className="grid items-start gap-3 sm:grid-cols-[10rem_1fr_10rem_auto]">
        <Field label="Type" error={errors.type?.message}>
          {(props) => (
            <Select {...props} {...register('type')}>
              {COST_TYPES.map((type) => (
                <option key={type} value={type}>
                  {COST_TYPE_LABELS[type]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="What it was for" error={errors.description?.message}>
          {(props) => (
            <Input maxLength={200} autoComplete="off" {...props} {...register('description')} />
          )}
        </Field>
        <Field label={`Amount (${order.currency})`} error={errors.amount?.message}>
          {(props) => (
            <Input
              inputMode="decimal"
              maxLength={13}
              autoComplete="off"
              placeholder="1500.00"
              {...props}
              {...register('amount')}
            />
          )}
        </Field>
        {/* Lined up with the inputs, under the height of a label. */}
        <SubmitButton pending={isSubmitting} variant="outline" className="sm:mt-[1.625rem]">
          Add cost
        </SubmitButton>
      </div>
    </form>
  );
}

/** What the work cost: labour, parts, and outside services. */
export function CostsCard({ order, canManage }: { order: WorkOrderDetail; canManage: boolean }) {
  const { toast } = useToast();
  const saved = useWorkOrderSaved();
  const [removing, setRemoving] = useState<MaintenanceCostInfo | null>(null);
  const editable = canManage && order.status !== 'CANCELLED';
  const money = (amount: string) => formatMoney(amount, order.currency);

  const remove = useMutation({
    mutationFn: (cost: MaintenanceCostInfo) =>
      api.maintenance.workOrders.removeCost(order.id, cost.id),
    onSuccess: (result, cost) => {
      toast({ title: 'Cost removed', description: cost.description });
      saved(result, { calendar: false });
      setRemoving(null);
    },
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Costs</CardTitle>
        <CardDescription>
          What this work cost the business. It is not charged to a customer from here.
        </CardDescription>
      </CardHeader>
      {order.costs.length === 0 ? (
        <CardContent>
          <p className="text-sm text-muted-foreground">No costs have been recorded.</p>
        </CardContent>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Type</TableHead>
              <TableHead>Description</TableHead>
              <TableHead>Added</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              {editable && <TableHead className="text-right">Actions</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {order.costs.map((cost) => (
              <TableRow key={cost.id}>
                <TableCell className="whitespace-nowrap font-medium">
                  {COST_TYPE_LABELS[cost.type]}
                </TableCell>
                <TableCell className="max-w-md break-words">{cost.description}</TableCell>
                <TableCell className="whitespace-nowrap text-sm">
                  {formatDateTime(cost.createdAt, order.timezone)}
                  <span className="block text-xs text-muted-foreground">
                    {cost.createdBy?.name ?? 'Someone no longer on the team'}
                  </span>
                </TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums">
                  {money(cost.amount)}
                </TableCell>
                {editable && (
                  <TableCell className="text-right">
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-destructive"
                      aria-label={`Remove the cost: ${cost.description}`}
                      onClick={() => setRemoving(cost)}
                    >
                      Remove
                    </Button>
                  </TableCell>
                )}
              </TableRow>
            ))}
            <TableRow>
              <TableCell colSpan={3} className="text-right font-semibold">
                Total
              </TableCell>
              <TableCell className="whitespace-nowrap text-right font-semibold tabular-nums">
                {money(order.totalCost)}
              </TableCell>
              {editable && <TableCell />}
            </TableRow>
          </TableBody>
        </Table>
      )}
      {editable && <AddCostForm order={order} />}

      <ConfirmDialog
        open={removing !== null}
        destructive
        title="Remove this cost?"
        description={
          removing
            ? `${COST_TYPE_LABELS[removing.type]}: ${removing.description}, ${money(removing.amount)}. It is taken off the total.`
            : ''
        }
        confirmLabel="Remove cost"
        pending={remove.isPending}
        error={remove.isError ? errorMessage(remove.error) : undefined}
        onCancel={() => {
          setRemoving(null);
          remove.reset();
        }}
        onConfirm={() => {
          if (removing) remove.mutate(removing);
        }}
      />
    </Card>
  );
}
