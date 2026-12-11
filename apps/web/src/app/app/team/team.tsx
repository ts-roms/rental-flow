'use client';

import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { useAuth } from '@/lib/auth';
import { InvitationsTable } from './invitations-table';
import { InviteForm } from './invite-form';
import { MembersTable } from './members-table';

export function Team() {
  const { can } = useAuth();
  return (
    <>
      <PageHeader title="Team" description="The people who work in this business." />
      <RequirePermission permission="members.update">
        <MembersTable />
        {can('members.invite') && <InviteForm />}
        <InvitationsTable />
      </RequirePermission>
    </>
  );
}
