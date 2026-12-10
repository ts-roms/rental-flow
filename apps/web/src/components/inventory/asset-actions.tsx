'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { ASSET_CONDITIONS, type AssetDetail } from '@rentflow/types';
import { Alert, Dialog, Field, Input, Select, Textarea, useToast } from '@rentflow/ui';
import {
  assetConditionSchema,
  assetRetireSchema,
  assetStatusSchema,
  assetTransferSchema,
  type AssetConditionInput,
  type AssetRetireInput,
  type AssetStatusInput,
  type AssetTransferInput,
} from '@rentflow/validation';
import { useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { ASSET_STATUS, CONDITION_LABELS } from '@/components/catalog/labels';
import { api } from '@/lib/api';
import { reportFormError } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';
import { FormFooter } from './form-footer';
import { useActiveBranches } from './use-active-branches';

export type AssetAction = 'status' | 'condition' | 'transfer' | 'retire';

const SETTABLE_STATUSES = ['AVAILABLE', 'MAINTENANCE', 'DAMAGED', 'LOST'] as const;

const TITLES: Record<AssetAction, string> = {
  status: 'Set status',
  condition: 'Record condition',
  transfer: 'Transfer to another branch',
  retire: 'Retire this asset',
};

const DESCRIPTIONS: Record<AssetAction, string> = {
  status: 'Whether the item can be put to work. Its physical condition is recorded separately.',
  condition: 'The physical state of the item as inspected. Each record is kept in its history.',
  transfer: 'Moves the item to another branch and logs the transfer.',
  retire:
    'Retiring is final: the asset leaves your rentable inventory and cannot be brought back. Its history is kept.',
};

interface ActionFormProps {
  asset: AssetDetail;
  onDone: () => void;
}

function useAssetSaved(onDone: () => void) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  return async (title: string, saved: AssetDetail) => {
    toast({ title, description: saved.assetTag });
    queryClient.setQueryData(queryKeys.catalog.asset(saved.id), saved);
    onDone();
    await queryClient.invalidateQueries({ queryKey: queryKeys.catalog.all });
  };
}

function StatusForm({ asset, onDone }: ActionFormProps) {
  const saved = useAssetSaved(onDone);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof assetStatusSchema>, unknown, AssetStatusInput>({
    resolver: zodResolver(assetStatusSchema),
    defaultValues: {
      status: SETTABLE_STATUSES.find((status) => status === asset.operationalStatus) ?? 'AVAILABLE',
      reason: '',
    },
  });
  const onSubmit = handleSubmit(async (values) => {
    try {
      await saved('Status changed', await api.assets.setStatus(asset.id, values));
    } catch (error) {
      reportFormError(error, setError, { fields: ['status', 'reason'] });
    }
  });
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <Field label="Status" error={errors.status?.message}>
        {(props) => (
          <Select {...props} {...register('status')}>
            {SETTABLE_STATUSES.map((status) => (
              <option key={status} value={status}>
                {ASSET_STATUS[status].label}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field
        label="Reason (optional)"
        hint="Kept in the inventory history."
        error={errors.reason?.message}
      >
        {(props) => <Input autoComplete="off" maxLength={300} {...props} {...register('reason')} />}
      </Field>
      <FormFooter pending={isSubmitting} onCancel={onDone}>
        Set status
      </FormFooter>
    </form>
  );
}

function ConditionForm({ asset, onDone }: ActionFormProps) {
  const saved = useAssetSaved(onDone);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof assetConditionSchema>, unknown, AssetConditionInput>({
    resolver: zodResolver(assetConditionSchema),
    defaultValues: { condition: asset.condition, notes: '' },
  });
  const onSubmit = handleSubmit(async (values) => {
    try {
      await saved('Condition recorded', await api.assets.recordCondition(asset.id, values));
    } catch (error) {
      reportFormError(error, setError, { fields: ['condition', 'notes'] });
    }
  });
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <Field label="Condition" error={errors.condition?.message}>
        {(props) => (
          <Select {...props} {...register('condition')}>
            {ASSET_CONDITIONS.map((condition) => (
              <option key={condition} value={condition}>
                {CONDITION_LABELS[condition]}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label="Notes" error={errors.notes?.message}>
        {(props) => <Textarea rows={3} maxLength={1000} {...props} {...register('notes')} />}
      </Field>
      <FormFooter pending={isSubmitting} onCancel={onDone}>
        Record condition
      </FormFooter>
    </form>
  );
}

function TransferForm({ asset, onDone }: ActionFormProps) {
  const saved = useAssetSaved(onDone);
  const { branches, ready } = useActiveBranches();
  const destinations = branches.filter((branch) => branch.id !== asset.branch.id);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof assetTransferSchema>, unknown, AssetTransferInput>({
    resolver: zodResolver(assetTransferSchema),
    defaultValues: { branchId: '', reason: '' },
  });
  const onSubmit = handleSubmit(async (values) => {
    try {
      await saved('Asset transferred', await api.assets.transfer(asset.id, values));
    } catch (error) {
      reportFormError(error, setError, { fields: ['branchId', 'reason'] });
    }
  });
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <Field
        label="To branch"
        hint={
          ready && destinations.length === 0
            ? 'There is no other branch available to you.'
            : `Now at ${asset.branch.name}.`
        }
        error={
          errors.branchId &&
          (errors.branchId.type === 'server' ? errors.branchId.message : 'Choose a branch')
        }
      >
        {(props) => (
          <Select key={destinations.length} {...props} {...register('branchId')}>
            <option value="">Choose…</option>
            {destinations.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field
        label="Reason (optional)"
        hint="Kept in the inventory history."
        error={errors.reason?.message}
      >
        {(props) => <Input autoComplete="off" maxLength={300} {...props} {...register('reason')} />}
      </Field>
      <FormFooter pending={isSubmitting} onCancel={onDone} disabled={destinations.length === 0}>
        Transfer
      </FormFooter>
    </form>
  );
}

function RetireForm({ asset, onDone }: ActionFormProps) {
  const saved = useAssetSaved(onDone);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof assetRetireSchema>, unknown, AssetRetireInput>({
    resolver: zodResolver(assetRetireSchema),
    defaultValues: { reason: '' },
  });
  const onSubmit = handleSubmit(async (values) => {
    try {
      await saved('Asset retired', await api.assets.retire(asset.id, values));
    } catch (error) {
      reportFormError(error, setError, { fields: ['reason'] });
    }
  });
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <Alert variant="warning">This cannot be undone.</Alert>
      <Field
        label="Reason"
        hint="Kept on record with the retirement."
        error={errors.reason?.message}
      >
        {(props) => <Textarea rows={3} maxLength={300} {...props} {...register('reason')} />}
      </Field>
      <FormFooter pending={isSubmitting} onCancel={onDone} destructive>
        Retire asset for good
      </FormFooter>
    </form>
  );
}

const FORMS = {
  status: StatusForm,
  condition: ConditionForm,
  transfer: TransferForm,
  retire: RetireForm,
} as const;

/** The dialog for one of the recorded changes to an asset. Each leaves its own history entry. */
export function AssetActionDialog({
  asset,
  action,
  onClose,
}: {
  asset: AssetDetail;
  action: AssetAction | null;
  onClose: () => void;
}) {
  const Form = action ? FORMS[action] : null;
  return (
    <Dialog
      open={action !== null}
      onClose={onClose}
      title={action ? TITLES[action] : ''}
      description={action ? DESCRIPTIONS[action] : undefined}
    >
      {Form && <Form asset={asset} onDone={onClose} />}
    </Dialog>
  );
}
