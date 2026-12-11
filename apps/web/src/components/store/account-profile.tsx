'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { PortalAddress, PortalProfile, PortalSession } from '@rentflow/types';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  ConfirmDialog,
  Dialog,
  Field,
  Input,
  useToast,
} from '@rentflow/ui';
import {
  portalAddressSchema,
  portalProfileSchema,
  type CustomerNotificationChoiceInput,
} from '@rentflow/validation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Switch } from '@/components/storefront-admin/switch';
import { SubmitButton } from '@/components/submit-button';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { errorMessage, reportFormError } from '@/lib/errors';
import { addressLine } from '@/lib/store';
import { portalKeys } from '@/lib/store-keys';
import { usePortal } from './account-shell';
import { StoreSignOutButton } from './portal-session';
import { useStore } from './store-context';
import { PageHeading } from './store-ui';

/** Puts a changed profile into the cached session, so every page shows it at once. */
function useProfileSaved(): (profile: PortalProfile) => void {
  const { slug } = useStore();
  const queryClient = useQueryClient();
  return (profile) => {
    queryClient.setQueryData<PortalSession>(portalKeys.session(slug), (session) =>
      session ? { ...session, customer: profile } : session,
    );
  };
}

const PROFILE_FIELDS = ['firstName', 'lastName', 'companyName', 'phone'] as const;

function ProfileForm({ customer }: { customer: PortalProfile }) {
  const { slug } = useStore();
  const { toast } = useToast();
  const saved = useProfileSaved();
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm({
    resolver: zodResolver(portalProfileSchema),
    defaultValues: {
      firstName: customer.firstName,
      lastName: customer.lastName,
      companyName: customer.companyName,
      phone: customer.phone,
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const profile = await api.portal(slug).updateProfile(values);
      saved(profile);
      reset({
        firstName: profile.firstName,
        lastName: profile.lastName,
        companyName: profile.companyName,
        phone: profile.phone,
      });
      toast({ variant: 'success', title: 'Profile saved' });
    } catch (error) {
      reportFormError(error, setError, { fields: PROFILE_FIELDS });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="First name" error={errors.firstName?.message}>
          {(control) => <Input autoComplete="given-name" {...control} {...register('firstName')} />}
        </Field>
        <Field label="Last name" error={errors.lastName?.message}>
          {(control) => <Input autoComplete="family-name" {...control} {...register('lastName')} />}
        </Field>
      </div>
      <Field label="Company (optional)" error={errors.companyName?.message}>
        {(control) => (
          <Input autoComplete="organization" {...control} {...register('companyName')} />
        )}
      </Field>
      <Field label="Phone number" error={errors.phone?.message}>
        {(control) => <Input type="tel" autoComplete="tel" {...control} {...register('phone')} />}
      </Field>
      <div>
        <SubmitButton pending={isSubmitting} disabled={!isDirty}>
          Save changes
        </SubmitButton>
      </div>
    </form>
  );
}

const ADDRESS_FIELDS = [
  'label',
  'addressLine',
  'city',
  'province',
  'postalCode',
  'country',
  'isDefault',
] as const;

function AddressForm({
  address,
  onDone,
}: {
  /** Null adds a new address. */
  address: PortalAddress | null;
  onDone: () => void;
}) {
  const { slug } = useStore();
  const { toast } = useToast();
  const saved = useProfileSaved();
  const defaultId = useId();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(portalAddressSchema),
    defaultValues: {
      label: address?.label ?? '',
      addressLine: address?.addressLine ?? '',
      city: address?.city ?? '',
      province: address?.province ?? '',
      postalCode: address?.postalCode ?? '',
      country: address?.country ?? 'PH',
      isDefault: address?.isDefault ?? false,
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const addresses = api.portal(slug).addresses;
      saved(address ? await addresses.update(address.id, values) : await addresses.add(values));
      toast({ variant: 'success', title: address ? 'Address saved' : 'Address added' });
      onDone();
    } catch (error) {
      reportFormError(error, setError, { fields: ADDRESS_FIELDS });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <Field label="Label (optional)" hint="Such as Home or Office." error={errors.label?.message}>
        {(control) => <Input maxLength={40} {...control} {...register('label')} />}
      </Field>
      <Field label="Street address" error={errors.addressLine?.message}>
        {(control) => (
          <Input autoComplete="street-address" {...control} {...register('addressLine')} />
        )}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="City" error={errors.city?.message}>
          {(control) => <Input autoComplete="address-level2" {...control} {...register('city')} />}
        </Field>
        <Field label="Province" error={errors.province?.message}>
          {(control) => (
            <Input autoComplete="address-level1" {...control} {...register('province')} />
          )}
        </Field>
        <Field label="Postal code" error={errors.postalCode?.message}>
          {(control) => (
            <Input autoComplete="postal-code" {...control} {...register('postalCode')} />
          )}
        </Field>
        <Field label="Country" hint="Two letters, such as PH." error={errors.country?.message}>
          {(control) => (
            <Input
              autoComplete="country"
              maxLength={2}
              className="uppercase"
              {...control}
              {...register('country')}
            />
          )}
        </Field>
      </div>
      <div className="flex items-center gap-3">
        <Checkbox id={defaultId} {...register('isDefault')} />
        <label htmlFor={defaultId} className="text-sm">
          Use as my main address
        </label>
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" onClick={onDone} disabled={isSubmitting}>
          Cancel
        </Button>
        <SubmitButton pending={isSubmitting}>
          {address ? 'Save address' : 'Add address'}
        </SubmitButton>
      </div>
    </form>
  );
}

function Addresses({ customer }: { customer: PortalProfile }) {
  const { slug } = useStore();
  const { toast } = useToast();
  const saved = useProfileSaved();
  /** The address being edited, "new" for a new one, or null when the dialog is closed. */
  const [editing, setEditing] = useState<PortalAddress | 'new' | null>(null);
  const [removing, setRemoving] = useState<PortalAddress | null>(null);

  const remove = useMutation({
    mutationFn: (address: PortalAddress) => api.portal(slug).addresses.remove(address.id),
    onSuccess: (profile) => {
      saved(profile);
      toast({ variant: 'success', title: 'Address removed' });
      setRemoving(null);
    },
  });

  return (
    <Card className="rounded-2xl">
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <CardTitle>Addresses</CardTitle>
          <CardDescription>
            For deliveries and paperwork, when the business needs one.
          </CardDescription>
        </div>
        <Button variant="outline" size="sm" onClick={() => setEditing('new')}>
          <Plus aria-hidden="true" />
          Add address
        </Button>
      </CardHeader>
      <CardContent>
        {customer.addresses.length === 0 ? (
          <p className="text-sm text-muted-foreground">You have not added an address.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {customer.addresses.map((address) => (
              <li
                key={address.id}
                className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-3 text-sm first:pt-0 last:pb-0"
              >
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="flex flex-wrap items-center gap-2 font-medium">
                    {address.label || 'Address'}
                    {address.isDefault && <Badge variant="info">Main address</Badge>}
                  </span>
                  <span className="break-words text-muted-foreground">
                    {addressLine([
                      address.addressLine,
                      address.city,
                      address.province,
                      address.postalCode,
                      address.country,
                    ])}
                  </span>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Edit ${address.label || 'address'}: ${address.addressLine}`}
                    onClick={() => setEditing(address)}
                  >
                    Edit
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Remove ${address.label || 'address'}: ${address.addressLine}`}
                    onClick={() => setRemoving(address)}
                  >
                    Remove
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? 'Add an address' : 'Edit address'}
      >
        {editing !== null && (
          <AddressForm
            address={editing === 'new' ? null : editing}
            onDone={() => setEditing(null)}
          />
        )}
      </Dialog>
      <ConfirmDialog
        open={removing !== null}
        destructive
        title="Remove this address?"
        description={removing ? removing.addressLine : ''}
        confirmLabel="Remove"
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

/** The customer's own choice about reminders. Each switch is saved as soon as it is moved. */
function Reminders({ customer }: { customer: PortalProfile }) {
  const { slug, info } = useStore();
  const { toast } = useToast();
  const saved = useProfileSaved();

  const save = useMutation({
    mutationFn: (choice: CustomerNotificationChoiceInput) =>
      api.portal(slug).setNotificationChoice(choice),
    onSuccess: (profile) => {
      saved(profile);
      toast({ variant: 'success', title: 'Reminder choice saved' });
    },
    onError: (error) =>
      toast({
        variant: 'error',
        title: 'Your choice was not saved',
        description: errorMessage(error),
      }),
  });
  // While a switch is being saved it already shows where it was moved to.
  const pending = save.isPending ? save.variables : undefined;

  return (
    <Card className="rounded-2xl">
      <CardHeader>
        <CardTitle>Reminders</CardTitle>
        <CardDescription>
          {info.name} can remind you shortly before a rental starts and before a return is due.
          Choose how you want to be reminded.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <ul className="flex flex-col divide-y divide-border">
          <li className="flex items-start justify-between gap-4 py-3 text-sm first:pt-0">
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="font-medium">Reminders by email</span>
              <span className="break-words text-muted-foreground">
                Sent to the address you sign in with.
              </span>
            </div>
            <Switch
              label="Reminders by email"
              checked={pending?.notifyEmail ?? customer.notifyEmail}
              disabled={save.isPending}
              onChange={(notifyEmail) => save.mutate({ notifyEmail })}
            />
          </li>
          <li className="flex items-start justify-between gap-4 py-3 text-sm last:pb-0">
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="font-medium">Reminders by text message</span>
              <span className="break-words text-muted-foreground">
                {customer.phone
                  ? `Sent to ${customer.phone}, when ${info.name} sends text messages.`
                  : `Sent to your phone number, when ${info.name} sends text messages.`}
              </span>
            </div>
            <Switch
              label="Reminders by text message"
              checked={pending?.notifySms ?? customer.notifySms}
              disabled={save.isPending}
              onChange={(notifySms) => save.mutate({ notifySms })}
            />
          </li>
        </ul>
        <p className="text-xs text-muted-foreground">
          These switches only turn reminders off. Messages your bookings need, such as
          confirmations, cancellations, payments and overdue returns, are always sent.
        </p>
      </CardContent>
    </Card>
  );
}

export function AccountProfile() {
  const { info } = useStore();
  const { session, customer } = usePortal();
  const { session: auth } = useAuth();

  return (
    <>
      <PageHeading title="Your profile" />

      <Card className="rounded-2xl">
        <CardHeader>
          <CardTitle>Your details</CardTitle>
          <CardDescription>What {info.name} knows you by.</CardDescription>
        </CardHeader>
        <CardContent>
          {/* A different sign-in is a different person: start the form from their details. */}
          <ProfileForm key={auth?.user.id ?? customer.id} customer={customer} />
        </CardContent>
      </Card>

      <Card className="rounded-2xl">
        <CardHeader>
          <CardTitle>Email</CardTitle>
          <CardDescription>
            The address you sign in with. It cannot be changed here.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-2 text-sm">
          <span className="break-all font-medium">{session.user.email}</span>
          {session.user.emailVerified ? (
            <Badge variant="success">Confirmed</Badge>
          ) : (
            <Badge variant="warning">Not confirmed yet</Badge>
          )}
          {!session.user.emailVerified && (
            <p className="w-full text-muted-foreground">
              Use &ldquo;Send the link again&rdquo; at the top of this page to get a new
              confirmation email.
            </p>
          )}
        </CardContent>
      </Card>

      <Reminders customer={customer} />

      <Addresses customer={customer} />

      <Card className="rounded-2xl">
        <CardHeader>
          <CardTitle>Sign out</CardTitle>
          <CardDescription>Ends your session on this device.</CardDescription>
        </CardHeader>
        <CardContent>
          <StoreSignOutButton />
        </CardContent>
      </Card>
    </>
  );
}
