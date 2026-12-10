'use client';

import type { MemberInfo } from '@rentflow/types';
import { Alert, Button, Checkbox, RadioGroup, useToast } from '@rentflow/ui';
import { updateMemberBranchesSchema } from '@rentflow/validation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { SubmitButton } from '@/components/submit-button';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { useBranches } from '@/lib/queries';
import { queryKeys } from '@/lib/query-keys';

interface BranchAccessFormProps {
  member: MemberInfo;
  onDone: () => void;
}

type Scope = 'all' | 'selected';

const SCOPE_OPTIONS = [
  { value: 'all', label: 'All branches', description: 'Including branches added later.' },
  { value: 'selected', label: 'Only selected branches' },
] as const;

export function BranchAccessForm({ member, onDone }: BranchAccessFormProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const branches = useBranches();
  const baseId = useId();
  const [scope, setScope] = useState<Scope>(member.branchIds.length === 0 ? 'all' : 'selected');
  const [selected, setSelected] = useState<readonly string[]>(member.branchIds);
  const [validationError, setValidationError] = useState<string>();

  const save = useMutation({
    mutationFn: (branchIds: string[]) => api.members.updateBranches(member.id, { branchIds }),
    onSuccess: async () => {
      toast({
        title: 'Branch access updated',
        description: `${member.firstName} ${member.lastName}`,
      });
      onDone();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.members }),
        // Changing your own branches changes what this session may see.
        member.isSelf ? queryClient.invalidateQueries({ queryKey: queryKeys.me }) : undefined,
      ]);
    },
  });

  function toggle(branchId: string, checked: boolean) {
    setValidationError(undefined);
    setSelected((current) =>
      checked ? [...current, branchId] : current.filter((id) => id !== branchId),
    );
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (scope === 'selected' && selected.length === 0) {
      setValidationError('Select at least one branch, or choose "All branches".');
      return;
    }
    // An empty list means every branch.
    const parsed = updateMemberBranchesSchema.safeParse({
      branchIds: scope === 'all' ? [] : selected,
    });
    if (!parsed.success) {
      setValidationError(parsed.error.issues[0]?.message ?? 'Check the selected branches');
      return;
    }
    save.mutate(parsed.data.branchIds);
  }

  if (branches.isPending) return <RowsSkeleton label="Loading branches" />;
  if (branches.isError) {
    return (
      <ErrorState
        subject="the branches"
        error={branches.error}
        onRetry={() => void branches.refetch()}
        retrying={branches.isFetching}
      />
    );
  }

  // Active branches, plus any inactive one the member already holds so it can be removed.
  const choices = branches.data.filter(
    (branch) => branch.status === 'ACTIVE' || member.branchIds.includes(branch.id),
  );
  const errorId = `${baseId}-error`;

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      {save.isError && <Alert variant="danger">{errorMessage(save.error)}</Alert>}
      <RadioGroup
        legend="Branch access"
        options={SCOPE_OPTIONS}
        value={scope}
        disabled={save.isPending}
        onChange={(next) => {
          setValidationError(undefined);
          setScope(next);
        }}
      />
      {scope === 'selected' && (
        <fieldset
          className="flex flex-col gap-3 border-t border-border pt-4"
          aria-describedby={validationError ? errorId : undefined}
        >
          <legend className="sr-only">Branches</legend>
          {choices.length === 0 && (
            <p className="text-sm text-muted-foreground">This business has no active branches.</p>
          )}
          {choices.map((branch) => {
            const id = `${baseId}-${branch.id}`;
            return (
              <div key={branch.id} className="flex items-center gap-3">
                <Checkbox
                  id={id}
                  checked={selected.includes(branch.id)}
                  disabled={save.isPending}
                  onChange={(event) => toggle(branch.id, event.target.checked)}
                />
                <label htmlFor={id} className="text-sm font-medium">
                  {branch.name}
                  {branch.status === 'INACTIVE' && (
                    <span className="font-normal text-muted-foreground"> (inactive)</span>
                  )}
                </label>
              </div>
            );
          })}
        </fieldset>
      )}
      {validationError && (
        <p id={errorId} role="alert" className="text-xs font-medium text-destructive">
          {validationError}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onDone} disabled={save.isPending}>
          Cancel
        </Button>
        <SubmitButton pending={save.isPending}>Save branch access</SubmitButton>
      </div>
    </form>
  );
}
