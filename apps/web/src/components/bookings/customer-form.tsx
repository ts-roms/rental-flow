'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { CUSTOMER_STATUS_LABELS, type CustomerInfo } from '@rentflow/types';
import { Alert, Field, Input, Select, Textarea, useToast } from '@rentflow/ui';
import { customerSchema, type CustomerInput } from '@rentflow/validation';
import { useQueryClient } from '@tanstack/react-query';
import { useForm, useWatch } from 'react-hook-form';
import type { z } from 'zod';
import { FormFooter } from '@/components/inventory/form-footer';
import { api } from '@/lib/api';
import { reportFormError } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';

const FIELDS = [
  'type',
  'firstName',
  'lastName',
  'companyName',
  'email',
  'phone',
  'groupTag',
  'status',
  'notes',
] as const;
const STATUSES = ['ACTIVE', 'BLOCKED', 'ARCHIVED'] as const;

interface CustomerFormProps {
  /** The customer to change. Leave out to add one. */
  customer?: CustomerInfo;
  /** For a new customer: what is already known, such as what was searched for. */
  prefill?: Partial<Pick<CustomerInfo, 'firstName' | 'lastName' | 'email' | 'phone'>>;
  /** Called with the saved customer, after which the form should close. */
  onSaved: (customer: CustomerInfo) => void;
  onCancel: () => void;
}

/** Adds or changes a customer. */
export function CustomerForm({ customer, prefill, onSaved, onCancel }: CustomerFormProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof customerSchema>, unknown, CustomerInput>({
    resolver: zodResolver(customerSchema),
    defaultValues: {
      type: customer?.type ?? 'INDIVIDUAL',
      firstName: customer?.firstName ?? prefill?.firstName ?? '',
      lastName: customer?.lastName ?? prefill?.lastName ?? '',
      companyName: customer?.companyName ?? '',
      email: customer?.email ?? prefill?.email ?? '',
      phone: customer?.phone ?? prefill?.phone ?? '',
      groupTag: customer?.groupTag ?? '',
      status: customer?.status ?? 'ACTIVE',
      notes: customer?.notes ?? '',
    },
  });
  const isCompany = useWatch({ control, name: 'type' }) === 'COMPANY';

  const onSubmit = handleSubmit(async (values) => {
    try {
      const saved = customer
        ? await api.customers.update(customer.id, values)
        : await api.customers.create(values);
      toast({
        title: customer ? 'Customer saved' : 'Customer added',
        description: saved.displayName,
      });
      queryClient.setQueryData(queryKeys.customers.detail(saved.id), saved);
      onSaved(saved);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.customers.all }),
        // Bookings show the customer's name.
        customer && queryClient.invalidateQueries({ queryKey: queryKeys.bookings.all }),
      ]);
    } catch (error) {
      reportFormError(error, setError, { fields: FIELDS });
    }
  });

  return (
    <form
      onSubmit={(event) => {
        // The form can sit inside another page's form; its submission is its own.
        event.stopPropagation();
        void onSubmit(event);
      }}
      noValidate
      className="flex flex-col gap-4"
    >
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <Field label="Customer type" error={errors.type?.message}>
        {(props) => (
          <Select {...props} {...register('type')}>
            <option value="INDIVIDUAL">A person</option>
            <option value="COMPANY">A company</option>
          </Select>
        )}
      </Field>
      {isCompany && (
        <Field label="Company name" error={errors.companyName?.message}>
          {(props) => (
            <Input autoComplete="off" maxLength={120} {...props} {...register('companyName')} />
          )}
        </Field>
      )}
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field
          label={isCompany ? 'Contact first name' : 'First name'}
          error={errors.firstName?.message}
        >
          {(props) => (
            <Input autoComplete="off" maxLength={80} {...props} {...register('firstName')} />
          )}
        </Field>
        <Field
          label={isCompany ? 'Contact last name (optional)' : 'Last name (optional)'}
          error={errors.lastName?.message}
        >
          {(props) => (
            <Input autoComplete="off" maxLength={80} {...props} {...register('lastName')} />
          )}
        </Field>
        <Field label="Email (optional)" error={errors.email?.message}>
          {(props) => (
            <Input
              type="email"
              autoComplete="off"
              maxLength={254}
              {...props}
              {...register('email')}
            />
          )}
        </Field>
        <Field label="Phone (optional)" error={errors.phone?.message}>
          {(props) => (
            <Input type="tel" autoComplete="off" maxLength={40} {...props} {...register('phone')} />
          )}
        </Field>
        <Field
          label="Customer group (optional)"
          hint="Matches the customer group on pricing rules, such as VIP."
          error={errors.groupTag?.message}
        >
          {(props) => (
            <Input autoComplete="off" maxLength={40} {...props} {...register('groupTag')} />
          )}
        </Field>
        <Field
          label="Status"
          hint="A blocked customer cannot be booked for. An archived one is hidden from lists."
          error={errors.status?.message}
        >
          {(props) => (
            <Select {...props} {...register('status')}>
              {STATUSES.map((status) => (
                <option key={status} value={status}>
                  {CUSTOMER_STATUS_LABELS[status]}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <Field label="Notes (optional)" hint="For your team only." error={errors.notes?.message}>
        {(props) => <Textarea rows={3} maxLength={2000} {...props} {...register('notes')} />}
      </Field>
      <FormFooter pending={isSubmitting} onCancel={onCancel}>
        {customer ? 'Save customer' : 'Add customer'}
      </FormFooter>
    </form>
  );
}
