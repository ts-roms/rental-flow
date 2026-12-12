'use client';

import { StatCard } from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { MailPlus, UserCheck, UserX, Users } from 'lucide-react';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { queryKeys } from '@/lib/query-keys';
import { InvitationsTable } from './invitations-table';
import { InviteForm } from './invite-form';
import { MembersTable } from './members-table';

/** The figures above the team. They share the lists' queries, so they cost no extra request. */
function TeamFigures() {
  const members = useQuery({
    queryKey: queryKeys.members,
    queryFn: ({ signal }) => api.members.list({ signal }),
  });
  const invitations = useQuery({
    queryKey: queryKeys.invitations,
    queryFn: ({ signal }) => api.invitations.list({ signal }),
  });
  const count = (value: number | undefined) => (value === undefined ? '…' : value.toLocaleString());
  const active = members.data?.filter((member) => member.status === 'ACTIVE').length;
  const suspended = members.data?.filter((member) => member.status === 'SUSPENDED').length;
  const waiting = invitations.data?.filter((invitation) => invitation.status === 'PENDING').length;
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <StatCard label="Members" icon={<Users />} value={count(members.data?.length)} />
      <StatCard label="Active" icon={<UserCheck />} tone="success" value={count(active)} />
      <StatCard
        label="Suspended"
        icon={<UserX />}
        tone="warning"
        value={count(suspended)}
        detail="Cannot sign in until reactivated"
      />
      <StatCard
        label="Invitations waiting"
        icon={<MailPlus />}
        tone="accent"
        value={count(waiting)}
        detail="Sent, not yet accepted"
      />
    </div>
  );
}

export function Team() {
  const { can } = useAuth();
  const canInvite = can('members.invite');
  return (
    <>
      <PageHeader title="Team" description="The people who work in this business." />
      <RequirePermission permission="members.update">
        <TeamFigures />
        <MembersTable />
        <div
          className={
            canInvite
              ? 'grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]'
              : 'flex flex-col gap-6'
          }
        >
          {canInvite && <InviteForm />}
          <InvitationsTable />
        </div>
      </RequirePermission>
    </>
  );
}
