'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { BranchInfo } from '@rentflow/types';
import { Alert, Button, Field, Input, Select, useToast } from '@rentflow/ui';
import { branchSchema, type BranchInput } from '@rentflow/validation';
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { SubmitButton } from '@/components/submit-button';
import { api } from '@/lib/api';
import { reportFormError } from '@/lib/errors';
import { supportedTimezones } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';

interface BranchFormProps {
  /** The branch being edited. Leave out to create one. */
  branch?: BranchInfo;
  onDone: () => void;
}

const FIELDS = [
  'code',
  'name',
  'phone',
  'email',
  'addressLine',
  'city',
  'province',
  'postalCode',
  'timezone',
] as const;

export function BranchForm({ branch, onDone }: BranchFormProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const timezones = useMemo(() => {
    const known = supportedTimezones();
    // A saved zone this browser does not list must stay selectable.
    return branch?.timezone && !known.includes(branch.timezone)
      ? [branch.timezone, ...known]
      : known;
  }, [branch?.timezone]);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof branchSchema>, unknown, BranchInput>({
    resolver: zodResolver(branchSchema),
    defaultValues: {
      code: branch?.code ?? '',
      name: branch?.name ?? '',
      phone: branch?.phone ?? '',
      email: branch?.email ?? '',
      addressLine: branch?.addressLine ?? '',
      city: branch?.city ?? '',
      province: branch?.province ?? '',
      postalCode: branch?.postalCode ?? '',
      timezone: branch?.timezone ?? null,
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const saved = branch
        ? await api.branches.update(branch.id, values)
        : await api.branches.create(values);
      toast({ title: branch ? 'Branch updated' : 'Branch created', description: saved.name });
      onDone();
      await queryClient.invalidateQueries({ queryKey: queryKeys.branches });
    } catch (error) {
      reportFormError(error, setError, { fields: FIELDS, codes: { CONFLICT: 'code' } });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <div className="grid items-start gap-4 sm:grid-cols-[10rem_1fr]">
        <Field label="Code" hint="Short and unique, for example MAIN." error={errors.code?.message}>
          {(control) => (
            <Input
              autoComplete="off"
              maxLength={20}
              className="uppercase"
              {...control}
              {...register('code')}
            />
          )}
        </Field>
        <Field label="Name" error={errors.name?.message}>
          {(control) => <Input autoComplete="off" {...control} {...register('name')} />}
        </Field>
      </div>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field label="Phone" error={errors.phone?.message}>
          {(control) => <Input type="tel" autoComplete="off" {...control} {...register('phone')} />}
        </Field>
        <Field label="Email" error={errors.email?.message}>
          {(control) => (
            <Input type="email" autoComplete="off" {...control} {...register('email')} />
          )}
        </Field>
      </div>
      <Field label="Address line" error={errors.addressLine?.message}>
        {(control) => <Input autoComplete="off" {...control} {...register('addressLine')} />}
      </Field>
      <div className="grid items-start gap-4 sm:grid-cols-3">
        <Field label="City" error={errors.city?.message}>
          {(control) => <Input autoComplete="off" {...control} {...register('city')} />}
        </Field>
        <Field label="Province" error={errors.province?.message}>
          {(control) => <Input autoComplete="off" {...control} {...register('province')} />}
        </Field>
        <Field label="Postal code" error={errors.postalCode?.message}>
          {(control) => (
            <Input autoComplete="off" maxLength={12} {...control} {...register('postalCode')} />
          )}
        </Field>
      </div>
      <Field
        label="Time zone"
        hint="Choose one only if this branch is in a different time zone from the business."
        error={errors.timezone?.message}
      >
        {(control) => (
          <Select
            {...control}
            {...register('timezone', {
              setValueAs: (value: string | null) => (value ? value : null),
            })}
          >
            <option value="">Business timezone</option>
            {timezones.map((zone) => (
              <option key={zone} value={zone}>
                {zone}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onDone} disabled={isSubmitting}>
          Cancel
        </Button>
        <SubmitButton pending={isSubmitting}>
          {branch ? 'Save changes' : 'Create branch'}
        </SubmitButton>
      </div>
    </form>
  );
}
