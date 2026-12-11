'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { PermissionKey, RoleInfo } from '@rentflow/types';
import { Alert, Button, Checkbox, Field, Input, useToast } from '@rentflow/ui';
import { createRoleSchema, type CreateRoleInput } from '@rentflow/validation';
import { useQueryClient } from '@tanstack/react-query';
import { useId } from 'react';
import { useController, useForm } from 'react-hook-form';
import type { z } from 'zod';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { SubmitButton } from '@/components/submit-button';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { reportFormError } from '@/lib/errors';
import { usePermissions } from '@/lib/queries';
import { queryKeys } from '@/lib/query-keys';
import { groupByModule } from './permission-groups';

interface RoleFormProps {
  /**
   * The role being edited. Leave out to create a new role. For a built-in role
   * only its permissions change: its name and description are fixed.
   */
  role?: RoleInfo;
  onDone: () => void;
}

export function RoleForm({ role, onDone }: RoleFormProps) {
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const catalogue = usePermissions();
  const baseId = useId();
  const lockedNoteId = `${baseId}-locked`;

  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof createRoleSchema>, unknown, CreateRoleInput>({
    resolver: zodResolver(createRoleSchema),
    defaultValues: {
      name: role?.name ?? '',
      description: role?.description ?? '',
      permissions: role?.permissions ?? [],
    },
  });
  const { field: selected } = useController({ control, name: 'permissions' });

  function toggle(key: PermissionKey, checked: boolean) {
    selected.onChange(
      checked ? [...selected.value, key] : selected.value.filter((held) => held !== key),
    );
  }

  const onSubmit = handleSubmit(async (values) => {
    try {
      const saved = !role
        ? await api.roles.create(values)
        : role.isSystem
          ? await api.roles.updatePermissions(role.id, { permissions: values.permissions })
          : await api.roles.update(role.id, values);
      toast({ title: role ? 'Role updated' : 'Role created', description: saved.name });
      onDone();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.roles }),
        queryClient.invalidateQueries({ queryKey: queryKeys.members }),
        // Editing a role you hold changes what this session may do.
        queryClient.invalidateQueries({ queryKey: queryKeys.me }),
      ]);
    } catch (error) {
      reportFormError(error, setError, { fields: ['name', 'description', 'permissions'] });
    }
  });

  if (catalogue.isPending) return <RowsSkeleton label="Loading permissions" />;
  if (catalogue.isError) {
    return (
      <ErrorState
        subject="the permissions"
        error={catalogue.error}
        onRetry={() => void catalogue.refetch()}
        retrying={catalogue.isFetching}
      />
    );
  }

  const groups = groupByModule(catalogue.data);
  const someLocked = catalogue.data.some((permission) => !can(permission.key));

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      {!role?.isSystem && (
        <>
          <Field label="Name" error={errors.name?.message}>
            {(props) => <Input autoComplete="off" {...props} {...register('name')} />}
          </Field>
          <Field
            label="Description"
            hint="Optional. Shown next to the role when assigning it."
            error={errors.description?.message}
          >
            {(props) => <Input autoComplete="off" {...props} {...register('description')} />}
          </Field>
        </>
      )}

      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <p className="text-sm font-medium">Permissions</p>
          {someLocked && (
            <p id={lockedNoteId} className="text-xs text-muted-foreground">
              Greyed-out permissions are ones you do not hold. You can only grant what you have.
            </p>
          )}
          {errors.permissions?.message && (
            <p role="alert" className="text-xs font-medium text-destructive">
              {errors.permissions.message}
            </p>
          )}
        </div>
        {groups.map((group) => (
          <fieldset key={group.module} className="flex flex-col gap-2.5">
            <legend className="mb-2 text-sm font-semibold">{group.module}</legend>
            {group.permissions.map((permission) => {
              const id = `${baseId}-${permission.key}`;
              const locked = !can(permission.key);
              return (
                <div key={permission.key} className="flex items-start gap-3">
                  <Checkbox
                    id={id}
                    className="mt-0.5"
                    checked={selected.value.includes(permission.key)}
                    disabled={locked || isSubmitting}
                    aria-describedby={locked ? lockedNoteId : undefined}
                    onChange={(event) => toggle(permission.key, event.target.checked)}
                  />
                  <label htmlFor={id} className="text-sm">
                    {permission.description}
                  </label>
                </div>
              );
            })}
          </fieldset>
        ))}
      </div>

      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onDone} disabled={isSubmitting}>
          Cancel
        </Button>
        <SubmitButton pending={isSubmitting}>{role ? 'Save changes' : 'Create role'}</SubmitButton>
      </div>
    </form>
  );
}
