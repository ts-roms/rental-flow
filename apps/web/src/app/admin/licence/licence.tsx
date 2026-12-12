'use client';

import { FEATURES, FEATURE_KEYS, type LicenceState, type LicenceStatus } from '@rentflow/types';
import {
  Alert,
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  Field,
  Input,
  Textarea,
  useToast,
  type BadgeProps,
} from '@rentflow/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, FileKey2, Minus } from 'lucide-react';
import { useId, useRef, useState, type FormEvent } from 'react';
import { UsageMeter } from '@/components/billing/usage-meter';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { Detail, DetailList } from '@/components/detail-list';
import { SubmitButton } from '@/components/submit-button';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useDeploymentMode } from '@/lib/deployment';
import { errorMessage } from '@/lib/errors';
import { formatDate, formatDateTime } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';

const STATE: Record<LicenceState, { label: string; variant: BadgeProps['variant'] }> = {
  VALID: { label: 'Valid', variant: 'success' },
  EXPIRING: { label: 'Expiring soon', variant: 'warning' },
  GRACE: { label: 'Expired, in grace period', variant: 'warning' },
  EXPIRED: { label: 'Expired', variant: 'danger' },
  NOT_YET_VALID: { label: 'Not started', variant: 'danger' },
  MISSING: { label: 'No licence', variant: 'danger' },
  INVALID: { label: 'Not valid', variant: 'danger' },
};

/** A licence file is a few hundred characters; this is far more than one needs. */
const MAX_FILE_BYTES = 16 * 1024;

function alertVariant(status: LicenceStatus): 'info' | 'warning' | 'danger' | 'success' {
  if (status.readOnly) return 'danger';
  if (status.state === 'GRACE' || status.state === 'EXPIRING') return 'warning';
  return 'success';
}

function StatusCard({ status }: { status: LicenceStatus }) {
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const { licence } = status;
  const state = STATE[status.state];
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle>Current licence</CardTitle>
          <Badge variant={state.variant}>{state.label}</Badge>
        </div>
        <CardDescription>
          {status.business
            ? `This installation serves ${status.business.name}.`
            : 'No business has been set up on this installation yet.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <Alert variant={alertVariant(status)}>{status.message}</Alert>
        {status.clockBehind && (
          <Alert variant="warning" title="The server clock looks wrong">
            This server has recorded a later time than its clock shows now. The licence is judged by
            the later time. Correct the server&rsquo;s date and time.
          </Alert>
        )}
        {licence ? (
          <DetailList>
            <Detail label="Licensed to">
              {licence.customer}
              {licence.reference ? ` (${licence.reference})` : ''}
            </Detail>
            <Detail label="Edition">{licence.edition}</Detail>
            <Detail label="Starts">{formatDate(licence.notBefore, timezone)}</Detail>
            <Detail label="Expires">{formatDate(licence.expiresAt, timezone)}</Detail>
            <Detail label="Grace period">
              {licence.graceDays === 0
                ? 'None'
                : `${licence.graceDays} days, until ${formatDate(status.graceEndsAt ?? licence.expiresAt, timezone)}`}
            </Detail>
            <Detail label="Licence number">
              <span className="break-all font-mono text-xs">{licence.id}</span>
            </Detail>
            {status.installedAt && (
              <Detail label="Installed">
                {formatDateTime(status.installedAt, timezone)}
                {status.installedBy
                  ? ` by ${status.installedBy === 'server' ? 'the server command line' : status.installedBy}`
                  : ''}
              </Detail>
            )}
            {licence.note && <Detail label="Note">{licence.note}</Detail>}
          </DetailList>
        ) : (
          <EmptyState
            icon={<FileKey2 />}
            title={
              status.state === 'MISSING' ? 'No licence is installed' : 'The licence cannot be read'
            }
            description="Install the licence file your supplier sent you, below."
          />
        )}
      </CardContent>
    </Card>
  );
}

function EntitlementsCard({ status }: { status: LicenceStatus }) {
  const { licence, usage } = status;
  if (!licence) return null;
  const included = new Set(licence.features);
  return (
    <Card>
      <CardHeader>
        <CardTitle>What the licence allows</CardTitle>
        <CardDescription>
          Limits and features come from the licence. Pending invitations count as users.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid items-start gap-8 lg:grid-cols-2">
        <div className="flex flex-col gap-5">
          <UsageMeter label="Users" used={usage?.users ?? 0} limit={licence.limits.maxUsers} />
          <UsageMeter
            label="Branches"
            used={usage?.branches ?? 0}
            limit={licence.limits.maxBranches}
          />
          <UsageMeter
            label="Bookings this month"
            used={usage?.bookingsThisMonth ?? 0}
            limit={licence.limits.maxBookingsPerMonth}
          />
          <UsageMeter
            label="File storage (MB)"
            used={Math.ceil((usage?.storageBytes ?? 0) / (1024 * 1024))}
            limit={licence.limits.maxStorageMb}
          />
          <UsageMeter
            label="Main categories"
            used={usage?.businessTypes ?? 0}
            limit={licence.limits.maxBusinessTypes}
          />
        </div>
        <ul className="grid gap-2 text-sm sm:grid-cols-2">
          {FEATURE_KEYS.map((key) => {
            const has = included.has(key);
            return (
              <li key={key} className="flex items-center gap-2">
                {has ? (
                  <Check aria-hidden className="size-4 shrink-0 text-success" />
                ) : (
                  <Minus aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                )}
                <span className={has ? undefined : 'text-muted-foreground'}>
                  {FEATURES[key]}
                  <span className="sr-only">{has ? ': included' : ': not included'}</span>
                </span>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

function InstallCard({ replacing }: { replacing: boolean }) {
  const queryClient = useQueryClient();
  const { refresh } = useAuth();
  const { toast } = useToast();
  const [text, setText] = useState('');
  const [fileError, setFileError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const errorId = useId();

  const install = useMutation({
    mutationFn: (licence: string) => api.platform.licence.install({ licence }),
    onSuccess: (status) => {
      queryClient.setQueryData(queryKeys.platform.licence, status);
      // Features, limits and the notice shown to everyone follow the licence.
      refresh();
      setText('');
      if (fileInput.current) fileInput.current.value = '';
      toast({ title: 'Licence installed' });
    },
  });

  async function onFile(file: File | undefined): Promise<void> {
    setFileError(null);
    install.reset();
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      setFileError('This file is too large to be a licence file.');
      return;
    }
    setText((await file.text()).trim());
  }

  function onSubmit(event: FormEvent): void {
    event.preventDefault();
    if (text.trim() === '') {
      setFileError('Choose the licence file, or paste its text.');
      return;
    }
    install.mutate(text);
  }

  const problem = fileError ?? (install.isError ? errorMessage(install.error) : null);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{replacing ? 'Install a new licence' : 'Install a licence'}</CardTitle>
        <CardDescription>
          Choose the licence file from your supplier, or paste its text.{' '}
          {replacing
            ? 'It replaces the current licence at once.'
            : 'It takes effect at once; nothing needs restarting.'}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          {problem && (
            <Alert id={errorId} variant="danger">
              {problem}
            </Alert>
          )}
          <Field label="Licence file">
            {(control) => (
              <Input
                {...control}
                ref={fileInput}
                type="file"
                accept=".lic,.txt,text/plain"
                onChange={(event) => void onFile(event.target.files?.[0])}
              />
            )}
          </Field>
          <Field label="Licence text" hint="Filled in from the file. You can also paste it here.">
            {(control) => (
              <Textarea
                {...control}
                rows={5}
                spellCheck={false}
                autoComplete="off"
                className="break-all font-mono text-xs"
                placeholder="RENTFLOW-LICENCE-1…"
                aria-describedby={problem ? errorId : control['aria-describedby']}
                value={text}
                onChange={(event) => {
                  setText(event.target.value);
                  setFileError(null);
                  install.reset();
                }}
              />
            )}
          </Field>
          <div>
            <SubmitButton pending={install.isPending}>Install licence</SubmitButton>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

export function LicencePage() {
  const mode = useDeploymentMode();
  const licence = useQuery({
    queryKey: queryKeys.platform.licence,
    queryFn: ({ signal }) => api.platform.licence.get({ signal }),
    enabled: mode === 'onprem',
  });

  if (mode === 'cloud') {
    return (
      <Card>
        <EmptyState
          icon={<FileKey2 />}
          title="Licences apply to self-hosted installations"
          description="This is the hosted service, where each business has a subscription instead."
        />
      </Card>
    );
  }
  if (licence.isPending) {
    return (
      <Card>
        <RowsSkeleton label="Loading the licence" rows={6} />
      </Card>
    );
  }
  if (licence.isError) {
    return (
      <Card>
        <ErrorState
          subject="the licence"
          error={licence.error}
          onRetry={() => void licence.refetch()}
          retrying={licence.isFetching}
        />
      </Card>
    );
  }
  return (
    <>
      <StatusCard status={licence.data} />
      <EntitlementsCard status={licence.data} />
      <InstallCard replacing={licence.data.licence !== null} />
    </>
  );
}
