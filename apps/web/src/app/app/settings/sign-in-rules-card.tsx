'use client';

import { IDLE_TIMEOUT_CHOICES, type SignInRules } from '@rentflow/types';
import { Alert, Card, CardContent, Label, Select, useToast } from '@rentflow/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { Switch } from '@/components/storefront-admin/switch';
import { SubmitButton } from '@/components/submit-button';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';
import { SECTIONS, SectionHeader } from './sections';

const NEVER = 'never';

/** "30 seconds", "15 minutes", "2 hours". */
export function idleWords(seconds: number) {
  if (seconds < 60) return `${seconds} seconds`;
  if (seconds < 3600) {
    const minutes = Math.round(seconds / 60);
    return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
  }
  const hours = Math.round((seconds / 3600) * 10) / 10;
  return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
}

function RulesForm({ rules, canManage }: { rules: SignInRules; canManage: boolean }) {
  const queryClient = useQueryClient();
  const { refresh } = useAuth();
  const { toast } = useToast();
  const idleId = useId();
  const singleId = useId();
  const [singleSession, setSingleSession] = useState(rules.singleSession);
  const [idle, setIdle] = useState(
    rules.idleTimeoutSeconds === null ? NEVER : String(rules.idleTimeoutSeconds),
  );
  const idleTimeoutSeconds = idle === NEVER ? null : Number(idle);
  const changed =
    singleSession !== rules.singleSession || idleTimeoutSeconds !== rules.idleTimeoutSeconds;
  // A value set some other way than this list is still shown, so saving keeps it.
  const choices: number[] = [...IDLE_TIMEOUT_CHOICES];
  if (rules.idleTimeoutSeconds !== null && !choices.includes(rules.idleTimeoutSeconds)) {
    choices.push(rules.idleTimeoutSeconds);
    choices.sort((a, b) => a - b);
  }

  const save = useMutation({
    mutationFn: () => api.business.signInRules.update({ singleSession, idleTimeoutSeconds }),
    onSuccess: async (saved) => {
      queryClient.setQueryData(queryKeys.signInRules, saved);
      toast({ title: 'Sign-in rules saved' });
      // This device follows the new time-out at once.
      refresh();
    },
  });

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
      className="flex flex-col gap-5"
    >
      {save.isError && <Alert variant="danger">{errorMessage(save.error)}</Alert>}

      <div className="flex items-start justify-between gap-4 rounded-lg border border-border p-4">
        <div className="flex flex-col gap-1">
          <span id={singleId} className="text-sm font-medium">
            One session per person
          </span>
          <p className="text-sm text-muted-foreground">
            When someone signs in, they are signed out on any other device or browser. The other
            device is told why.
          </p>
        </div>
        <Switch
          checked={singleSession}
          onChange={setSingleSession}
          label="One session per person"
          disabled={!canManage || save.isPending}
        />
      </div>

      <div className="flex flex-col gap-1.5 rounded-lg border border-border p-4">
        <Label htmlFor={idleId}>Sign out after inactivity</Label>
        <p id={`${idleId}-hint`} className="text-sm text-muted-foreground">
          Someone who stops using RentFlow is warned, then signed out. Loading data in the
          background does not count as using it.
        </p>
        <Select
          id={idleId}
          aria-describedby={`${idleId}-hint`}
          className="mt-1 w-full sm:w-64"
          value={idle}
          disabled={!canManage || save.isPending}
          onChange={(event) => setIdle(event.target.value)}
        >
          {choices.map((seconds) => (
            <option key={seconds} value={String(seconds)}>
              After {idleWords(seconds)}
            </option>
          ))}
          <option value={NEVER}>Never</option>
        </Select>
      </div>

      <p className="text-sm text-muted-foreground">
        These rules are for your team. Customers on your booking site stay signed in as before.
        Sessions already open are not ended: a new time-out applies from their next step, and one
        session per person from the next sign-in.
      </p>

      {canManage && (
        <div className="flex justify-end">
          <SubmitButton pending={save.isPending} disabled={!changed}>
            Save sign-in rules
          </SubmitButton>
        </div>
      )}
    </form>
  );
}

/** How staff stay signed in: one session each, and the idle time-out. */
export function SignInRulesCard({ canManage }: { canManage: boolean }) {
  const rules = useQuery({
    queryKey: queryKeys.signInRules,
    queryFn: ({ signal }) => api.business.signInRules.get({ signal }),
  });

  return (
    <Card id={SECTIONS.signIn.id} className="scroll-mt-24">
      <SectionHeader
        section={SECTIONS.signIn}
        description="How your team stays signed in: one session each, and signing out when RentFlow is left alone."
      />
      {rules.data ? (
        <CardContent>
          <RulesForm
            // A saved change becomes the starting point.
            key={`${rules.data.singleSession}-${rules.data.idleTimeoutSeconds}`}
            rules={rules.data}
            canManage={canManage}
          />
        </CardContent>
      ) : rules.isPending ? (
        <RowsSkeleton label="Loading the sign-in rules" rows={3} />
      ) : (
        <ErrorState
          subject="the sign-in rules"
          error={rules.error}
          onRetry={() => void rules.refetch()}
          retrying={rules.isFetching}
        />
      )}
    </Card>
  );
}
