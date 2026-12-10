'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { StorefrontErrorCodes, type TenantDomainInfo } from '@rentflow/types';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  Field,
  Input,
  Spinner,
  useToast,
} from '@rentflow/ui';
import { tenantDomainSchema, type TenantDomainInput } from '@rentflow/validation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Globe } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { ConfirmAction } from '@/components/catalog/confirm-action';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { CopyButton } from '@/components/storefront-admin/copy-button';
import { SubmitButton } from '@/components/submit-button';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth, useSession, useTimezone } from '@/lib/auth';
import { errorMessage, reportFormError } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';

function AddDomainForm() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof tenantDomainSchema>, unknown, TenantDomainInput>({
    resolver: zodResolver(tenantDomainSchema),
    defaultValues: { domain: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const added = await api.storefront.domains.add(values);
      reset();
      toast({
        title: 'Domain added',
        description: `Create the DNS record shown for ${added.domain}, then check it.`,
      });
      await queryClient.invalidateQueries({ queryKey: queryKeys.storefront.domains });
    } catch (error) {
      reportFormError(error, setError, {
        fields: ['domain'],
        codes: { [StorefrontErrorCodes.DOMAIN_TAKEN]: 'domain' },
      });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <div className="grid items-start gap-4 sm:grid-cols-[minmax(0,24rem)_auto]">
        <Field
          label="Domain"
          hint="A domain you own, such as rentals.example.com. No https:// and no path."
          error={errors.domain?.message}
        >
          {(props) => (
            <Input
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={253}
              {...props}
              {...register('domain')}
            />
          )}
        </Field>
        {/* Lines the button up with the input, which sits under a label. */}
        <SubmitButton pending={isSubmitting} className="sm:mt-[1.375rem]">
          Add domain
        </SubmitButton>
      </div>
    </form>
  );
}

function RecordRow({ label, value, subject }: { label: string; value: string; subject: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
      <dt className="w-14 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2">
        <code className="min-w-0 break-all">{value}</code>
        <CopyButton value={value} subject={subject} />
      </dd>
    </div>
  );
}

function DomainItem({
  domain,
  canManage,
  canCheck,
  onRemove,
}: {
  domain: TenantDomainInfo;
  canManage: boolean;
  /** Checking needs the plan feature as well as the permission. */
  canCheck: boolean;
  onRemove: () => void;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const timezone = useTimezone();

  const check = useMutation({
    mutationFn: () => api.storefront.domains.verify(domain.id),
    onSuccess: (checked) => {
      queryClient.setQueryData<TenantDomainInfo[]>(queryKeys.storefront.domains, (current) =>
        current?.map((other) => (other.id === checked.id ? checked : other)),
      );
      toast(
        checked.verified
          ? { title: 'Domain verified', description: checked.domain }
          : {
              variant: 'info',
              title: 'Not verified yet',
              description: checked.lastCheckError || checked.domain,
            },
      );
    },
    onError: (error) =>
      toast({
        variant: 'error',
        title: 'The domain could not be checked',
        description: errorMessage(error),
      }),
  });

  return (
    <li className="flex flex-col gap-3 py-5 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="break-all font-medium">{domain.domain}</span>
          {domain.verified ? (
            <Badge variant="success">Verified</Badge>
          ) : domain.lastCheckError ? (
            <Badge variant="danger">Not verified</Badge>
          ) : (
            <Badge variant="warning">Waiting</Badge>
          )}
        </div>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            {canCheck && (
              <Button
                variant="outline"
                size="sm"
                disabled={check.isPending}
                aria-label={`Check ${domain.domain} now`}
                onClick={() => check.mutate()}
              >
                {check.isPending && <Spinner />}
                Check now
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              className="text-destructive"
              aria-label={`Remove ${domain.domain}`}
              onClick={onRemove}
            >
              Remove
            </Button>
          </div>
        )}
      </div>

      {!domain.verified && domain.lastCheckError && (
        <p className="text-sm text-destructive">{domain.lastCheckError}</p>
      )}
      <p className="text-xs text-muted-foreground">
        {domain.verified && domain.verifiedAt
          ? `Verified ${formatDateTime(domain.verifiedAt, timezone)}. `
          : ''}
        {domain.lastCheckedAt
          ? `Last checked ${formatDateTime(domain.lastCheckedAt, timezone)}.`
          : 'Not checked yet.'}
      </p>

      <div className="rounded-md border border-border px-3 py-1">
        <p className="pt-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {domain.verified
            ? 'Keep this DNS record in place'
            : 'Create this DNS record where the domain is managed'}
        </p>
        <dl className="divide-y divide-border">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
            <dt className="w-14 shrink-0 text-muted-foreground">Type</dt>
            <dd>
              <code>{domain.record.type}</code>
            </dd>
          </div>
          <RecordRow
            label="Name"
            value={domain.record.name}
            subject={`the record name for ${domain.domain}`}
          />
          <RecordRow
            label="Value"
            value={domain.record.value}
            subject={`the record value for ${domain.domain}`}
          />
        </dl>
      </div>
    </li>
  );
}

/** Domains of the business's own that show its public site. */
export function DomainsTab({ canManage }: { canManage: boolean }) {
  const { can } = useAuth();
  const session = useSession();
  const inPlan = session.features.includes('custom_domain');
  const [removing, setRemoving] = useState<TenantDomainInfo | null>(null);

  const domains = useQuery({
    queryKey: queryKeys.storefront.domains,
    queryFn: ({ signal }) => api.storefront.domains.list({ signal }),
  });

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Your own domain</CardTitle>
          <CardDescription>
            Show the public site at an address of your own instead of the one on the Status tab.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Alert variant="info" title="What a domain needs before it works">
            <ul className="mt-1 flex list-disc flex-col gap-1 pl-5">
              <li>
                The DNS record shown here only proves that the domain is yours. It does not send
                visitors anywhere.
              </li>
              <li>
                The domain must also be pointed at this service, and accepted by it. That is set up
                by whoever hosts RentFlow for you; ask them before telling customers the address.
              </li>
              <li>
                Known limitation: customers can browse on your own domain, but signing in and
                booking there only work when the service&rsquo;s API is reachable on the same site
                as that domain. If it is not, customers sign in at the standard address.
              </li>
            </ul>
          </Alert>

          {!inPlan ? (
            <Alert variant="warning" title="Your plan does not include custom domains">
              <p>
                Domains cannot be added or checked on the current plan. Domains already listed can
                still be removed.{' '}
                {can('billing.read') ? (
                  <TextLink href="/app/billing">See plans on the Billing page</TextLink>
                ) : (
                  'Ask an owner of the business to change the plan.'
                )}
              </p>
            </Alert>
          ) : (
            canManage && <AddDomainForm />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Domains</CardTitle>
          <CardDescription>
            A domain is used once its record has been found. DNS changes can take a few hours to
            show.
          </CardDescription>
        </CardHeader>
        {domains.isPending ? (
          <RowsSkeleton label="Loading the domains" rows={3} />
        ) : domains.isError ? (
          <ErrorState
            subject="the domains"
            error={domains.error}
            onRetry={() => void domains.refetch()}
            retrying={domains.isFetching}
          />
        ) : domains.data.length === 0 ? (
          <EmptyState
            icon={<Globe />}
            title="No domains"
            description="Domains you add are listed here with the DNS record to create."
          />
        ) : (
          <CardContent>
            <ul className="flex flex-col divide-y divide-border">
              {domains.data.map((domain) => (
                <DomainItem
                  key={domain.id}
                  domain={domain}
                  canManage={canManage}
                  canCheck={inPlan}
                  onRemove={() => setRemoving(domain)}
                />
              ))}
            </ul>
          </CardContent>
        )}
      </Card>

      <ConfirmAction
        target={removing}
        onClose={() => setRemoving(null)}
        title="Remove this domain?"
        description={(domain) =>
          `${domain.domain} will stop showing the public site. To use it again it must be added and verified again, with a new DNS record.`
        }
        confirmLabel="Remove domain"
        action={(domain) => api.storefront.domains.remove(domain.id)}
        success={(domain) => ({ title: 'Domain removed', description: domain.domain })}
        invalidate={queryKeys.storefront.domains}
      />
    </>
  );
}
