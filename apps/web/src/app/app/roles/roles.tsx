'use client';

import type { RoleInfo } from '@rentflow/types';
import { Alert, Button, ConfirmDialog, Dialog, useToast } from '@rentflow/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth, useSession } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';
import { RoleDetails } from './role-details';
import { RoleForm } from './role-form';
import { RolesTable } from './roles-table';

export type RolePanel =
  { mode: 'create' } | { mode: 'view' | 'edit' | 'delete' | 'reset'; role: RoleInfo };

/** What this session may do to a role. The API decides; this only hides what it would refuse. */
export interface RoleRights {
  canEdit: (role: RoleInfo) => boolean;
  canDelete: (role: RoleInfo) => boolean;
  canReset: (role: RoleInfo) => boolean;
}

export function Roles() {
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [panel, setPanel] = useState<RolePanel | null>(null);
  const session = useSession();
  // Custom roles are a plan feature. Changing what a built-in role may do is
  // open on every plan, except for Owner and Administrator.
  const inPlan = session.features.includes('custom_roles');
  const canManage = can('roles.manage');
  const canCustom = canManage && inPlan;
  const rights: RoleRights = {
    canEdit: (role) => (role.isSystem ? canManage && role.isEditable : canCustom),
    canDelete: (role) => !role.isSystem && canCustom,
    canReset: (role) => canManage && role.isCustomized,
  };

  const reset = useMutation({
    mutationFn: (role: RoleInfo) => api.roles.resetPermissions(role.id),
    onSuccess: async (role) => {
      setPanel(null);
      toast({ title: 'Role reset to default', description: role.name });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.roles }),
        queryClient.invalidateQueries({ queryKey: queryKeys.members }),
        queryClient.invalidateQueries({ queryKey: queryKeys.me }),
      ]);
    },
  });

  const remove = useMutation({
    mutationFn: (role: RoleInfo) => api.roles.remove(role.id),
    onSuccess: async (_result, role) => {
      setPanel(null);
      toast({ title: 'Role deleted', description: role.name });
      await queryClient.invalidateQueries({ queryKey: queryKeys.roles });
    },
  });

  function closePanel() {
    setPanel(null);
    remove.reset();
    reset.reset();
  }

  /**
   * Closes a dialog only while it is still the one shown. A dialog also reports
   * closing when another takes its place (View, then Edit), and that report
   * arrives after the new one has opened: it must not close the new one.
   */
  function closeWhen(...modes: RolePanel['mode'][]) {
    return () => {
      setPanel((current) => (current && modes.includes(current.mode) ? null : current));
      remove.reset();
      reset.reset();
    };
  }

  const viewing = panel?.mode === 'view' ? panel.role : null;
  const deleting = panel?.mode === 'delete' ? panel.role : null;
  const resetting = panel?.mode === 'reset' ? panel.role : null;
  const editing = panel?.mode === 'create' || panel?.mode === 'edit' ? panel : null;

  return (
    <>
      <PageHeader
        title="Roles"
        description="Roles decide what each member of the team can see and do."
        actions={
          canCustom &&
          can('roles.read') && (
            <Button onClick={() => setPanel({ mode: 'create' })}>
              <Plus aria-hidden="true" />
              New role
            </Button>
          )
        }
      />
      <RequirePermission permission="roles.manage">
        {!inPlan && (
          <Alert variant="info">
            Custom roles are not included in your plan. You can still change what the built-in roles
            may do.
            {can('billing.read') && (
              <>
                {' '}
                <TextLink href="/app/billing">View plans</TextLink>
              </>
            )}
          </Alert>
        )}
        <div className="flex flex-col gap-6">
          <RolesTable rights={rights} onOpen={setPanel} />
        </div>

        <Dialog
          open={viewing !== null}
          onClose={closeWhen('view')}
          size="lg"
          title={viewing?.name ?? 'Role'}
          description={viewing?.description || undefined}
        >
          {viewing && (
            <RoleDetails
              role={viewing}
              canEdit={rights.canEdit(viewing)}
              canDelete={rights.canDelete(viewing)}
              canReset={rights.canReset(viewing)}
              onEdit={() => setPanel({ mode: 'edit', role: viewing })}
              onDelete={() => setPanel({ mode: 'delete', role: viewing })}
              onReset={() => setPanel({ mode: 'reset', role: viewing })}
            />
          )}
        </Dialog>

        <Dialog
          open={editing !== null}
          onClose={closeWhen('create', 'edit')}
          size="lg"
          title={editing?.mode === 'edit' ? `Edit ${editing.role.name}` : 'New role'}
          description="Choose what people holding this role can do."
        >
          {editing && (
            <RoleForm
              role={editing.mode === 'edit' ? editing.role : undefined}
              onDone={closePanel}
            />
          )}
        </Dialog>

        <ConfirmDialog
          open={deleting !== null}
          destructive
          title="Delete this role?"
          description={`${deleting?.name ?? 'This role'} will be deleted. A role that members still hold cannot be deleted.`}
          confirmLabel="Delete role"
          pending={remove.isPending}
          error={remove.isError ? errorMessage(remove.error) : undefined}
          onCancel={closeWhen('delete')}
          onConfirm={() => {
            if (deleting) remove.mutate(deleting);
          }}
        />

        <ConfirmDialog
          open={resetting !== null}
          title="Reset this role to its default?"
          description={`${resetting?.name ?? 'This role'} goes back to the permissions it came with. Everyone holding it is affected straight away.`}
          confirmLabel="Reset role"
          pending={reset.isPending}
          error={reset.isError ? errorMessage(reset.error) : undefined}
          onCancel={closeWhen('reset')}
          onConfirm={() => {
            if (resetting) reset.mutate(resetting);
          }}
        />
      </RequirePermission>
    </>
  );
}
