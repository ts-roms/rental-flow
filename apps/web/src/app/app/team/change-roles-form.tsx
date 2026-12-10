'use client';

import { coversPermissions, type MemberInfo } from '@rentflow/types';
import { Alert, Button, Checkbox, EmptyState, useToast } from '@rentflow/ui';
import { updateMemberRolesSchema } from '@rentflow/validation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { SubmitButton } from '@/components/submit-button';
import { api } from '@/lib/api';
import { useSession } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';
import { useRoles } from '@/lib/queries';
import { queryKeys } from '@/lib/query-keys';

interface ChangeRolesFormProps {
  member: MemberInfo;
  onDone: () => void;
}

export function ChangeRolesForm({ member, onDone }: ChangeRolesFormProps) {
  const session = useSession();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const roles = useRoles();
  const baseId = useId();
  const [selected, setSelected] = useState<readonly string[]>(() =>
    member.roles.map((role) => role.id),
  );
  const [validationError, setValidationError] = useState<string>();

  const save = useMutation({
    mutationFn: (roleIds: string[]) => api.members.updateRoles(member.id, { roleIds }),
    onSuccess: async () => {
      toast({ title: 'Roles updated', description: `${member.firstName} ${member.lastName}` });
      onDone();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.members }),
        queryClient.invalidateQueries({ queryKey: queryKeys.roles }),
        // Changing your own roles changes what this session may do.
        member.isSelf ? queryClient.invalidateQueries({ queryKey: queryKeys.me }) : undefined,
      ]);
    },
  });

  function toggle(roleId: string, checked: boolean) {
    setValidationError(undefined);
    setSelected((current) =>
      checked ? [...current, roleId] : current.filter((id) => id !== roleId),
    );
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const parsed = updateMemberRolesSchema.safeParse({ roleIds: selected });
    if (!parsed.success) {
      setValidationError(parsed.error.issues[0]?.message ?? 'Select at least one role');
      return;
    }
    save.mutate(parsed.data.roleIds);
  }

  if (roles.isPending) return <RowsSkeleton label="Loading roles" />;
  if (roles.isError) {
    return (
      <ErrorState
        subject="the roles"
        error={roles.error}
        onRetry={() => void roles.refetch()}
        retrying={roles.isFetching}
      />
    );
  }
  if (roles.data.length === 0) return <EmptyState title="This business has no roles" />;

  const errorId = `${baseId}-error`;

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      {save.isError && <Alert variant="danger">{errorMessage(save.error)}</Alert>}
      <fieldset
        className="flex flex-col gap-3"
        aria-describedby={validationError ? errorId : undefined}
      >
        <legend className="sr-only">Roles</legend>
        {roles.data.map((role) => {
          const id = `${baseId}-${role.id}`;
          // Nobody can hand out, or take away, a role stronger than their own access.
          const grantable = coversPermissions(session.permissions, role.permissions);
          return (
            <div key={role.id} className="flex items-start gap-3">
              <Checkbox
                id={id}
                className="mt-0.5"
                checked={selected.includes(role.id)}
                disabled={!grantable || save.isPending}
                aria-describedby={`${id}-description`}
                onChange={(event) => toggle(role.id, event.target.checked)}
              />
              <div className="flex flex-col gap-0.5 text-sm">
                <label htmlFor={id} className="font-medium">
                  {role.name}
                </label>
                <span id={`${id}-description`} className="text-muted-foreground">
                  {grantable
                    ? role.description
                    : 'Includes permissions you do not hold, so you cannot change it.'}
                </span>
              </div>
            </div>
          );
        })}
      </fieldset>
      {validationError && (
        <p id={errorId} role="alert" className="text-xs font-medium text-destructive">
          {validationError}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onDone} disabled={save.isPending}>
          Cancel
        </Button>
        <SubmitButton pending={save.isPending}>Save roles</SubmitButton>
      </div>
    </form>
  );
}
