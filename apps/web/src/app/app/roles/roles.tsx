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

export type RolePanel = { mode: 'create' } | { mode: 'view' | 'edit' | 'delete'; role: RoleInfo };

export function Roles() {
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [panel, setPanel] = useState<RolePanel | null>(null);
  const session = useSession();
  // Custom roles are a plan feature; without it roles can only be viewed.
  const inPlan = session.features.includes('custom_roles');
  const canManage = can('roles.manage') && inPlan;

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
  }

  const viewing = panel?.mode === 'view' ? panel.role : null;
  const deleting = panel?.mode === 'delete' ? panel.role : null;
  const editing = panel?.mode === 'create' || panel?.mode === 'edit' ? panel : null;

  return (
    <>
      <PageHeader
        title="Roles"
        description="Roles decide what each member of the team can see and do."
        actions={
          canManage &&
          can('roles.read') && (
            <Button onClick={() => setPanel({ mode: 'create' })}>
              <Plus aria-hidden="true" />
              New role
            </Button>
          )
        }
      />
      <RequirePermission permission="roles.read">
        {!inPlan && (
          <Alert variant="info">
            Custom roles are not included in your plan.
            {can('billing.read') && (
              <>
                {' '}
                <TextLink href="/app/billing">View plans</TextLink>
              </>
            )}
          </Alert>
        )}
        <RolesTable canManage={canManage} onOpen={setPanel} />

        <Dialog
          open={viewing !== null}
          onClose={closePanel}
          size="lg"
          title={viewing?.name ?? 'Role'}
          description={viewing?.description || undefined}
        >
          {viewing && (
            <RoleDetails
              role={viewing}
              canManage={canManage}
              onEdit={() => setPanel({ mode: 'edit', role: viewing })}
              onDelete={() => setPanel({ mode: 'delete', role: viewing })}
            />
          )}
        </Dialog>

        <Dialog
          open={editing !== null}
          onClose={closePanel}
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
          onCancel={closePanel}
          onConfirm={() => {
            if (deleting) remove.mutate(deleting);
          }}
        />
      </RequirePermission>
    </>
  );
}
