'use client';

import { Card } from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { Clock, MailCheck, MailWarning, MonitorSmartphone, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { formatTime } from '@/components/bookings/time';
import { api } from '@/lib/api';
import { useSession, useTimezone } from '@/lib/auth';
import { deviceLabel, formatDate } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';

function Fact({
  icon: Icon,
  label,
  note,
  tone = 'primary',
  children,
}: {
  icon: LucideIcon;
  label: string;
  note?: ReactNode;
  tone?: 'primary' | 'warning';
  children: ReactNode;
}) {
  return (
    <Card className="flex items-start gap-3 p-4">
      <span
        aria-hidden="true"
        className={
          tone === 'warning'
            ? 'inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-warning/15 text-warning'
            : 'inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary'
        }
      >
        <Icon className="size-5" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-xs text-muted-foreground">{label}</span>
        <div className="font-semibold">{children}</div>
        {note && <span className="break-words text-xs text-muted-foreground">{note}</span>}
      </div>
    </Card>
  );
}

/** The account's sign-in at a glance: where it is signed in, and its email address. */
export function SecuritySummary() {
  const { user } = useSession();
  const timezone = useTimezone();
  // The same list the devices card shows, so this costs no second request.
  const sessions = useQuery({
    queryKey: queryKeys.sessions,
    queryFn: ({ signal }) => api.auth.sessions.list({ signal }),
  });
  const count = sessions.data?.length;
  const latestOther = sessions.data
    ?.filter((session) => !session.current)
    .sort((a, b) => b.lastUsedAt.localeCompare(a.lastUsedAt))[0];

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      <Fact
        icon={MonitorSmartphone}
        label="Signed in on"
        note={
          count === undefined
            ? undefined
            : count <= 1
              ? 'Only this device.'
              : `This device and ${count - 1} ${count - 1 === 1 ? 'other' : 'others'}.`
        }
      >
        {count === undefined ? '…' : `${count} ${count === 1 ? 'device' : 'devices'}`}
      </Fact>
      <Fact
        icon={Clock}
        label="Last used elsewhere"
        note={latestOther ? deviceLabel(latestOther.userAgent) : undefined}
      >
        {sessions.data === undefined
          ? '…'
          : latestOther
            ? `${formatDate(latestOther.lastUsedAt, timezone)}, ${formatTime(latestOther.lastUsedAt, timezone)}`
            : 'Nowhere else'}
      </Fact>
      <Fact
        icon={user.emailVerified ? MailCheck : MailWarning}
        tone={user.emailVerified ? 'primary' : 'warning'}
        label="Email address"
        note={user.email}
      >
        {user.emailVerified ? 'Verified' : 'Not verified yet'}
      </Fact>
    </div>
  );
}
