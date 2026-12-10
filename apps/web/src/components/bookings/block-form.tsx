'use client';

import type { BranchInfo } from '@rentflow/types';
import { Alert, Field, Input, Select, useToast } from '@rentflow/ui';
import { blockSchema, type BlockBody } from '@rentflow/validation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { FormFooter } from '@/components/inventory/form-footer';
import { apiFieldErrors, issueErrors, type FieldErrors } from '@/components/pricing/form-issues';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';
import { localInputToIso, toLocalInputValue } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';

type Kind = 'ASSET' | 'RESOURCE';

/** Takes one asset or resource of a branch out of booking for a time. */
export function BlockForm({
  branch,
  start: givenStart,
  onDone,
}: {
  branch: BranchInfo;
  /** When the block starts as the form opens; the next full hour unless given. */
  start?: Date | undefined;
  onDone: () => void;
}) {
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const canPick = can('inventory.read');
  const [kind, setKind] = useState<Kind>('ASSET');
  const [targetId, setTargetId] = useState('');
  const [period, setPeriod] = useState(() => {
    const start = givenStart ? new Date(givenStart) : new Date();
    if (!givenStart) start.setHours(start.getHours() + 1, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    return { start: toLocalInputValue(start), end: toLocalInputValue(end) };
  });
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});

  const assetQuery = { branchId: branch.id, pageSize: 100, sort: 'assetTag' };
  const assets = useQuery({
    queryKey: queryKeys.catalog.assets(assetQuery),
    queryFn: ({ signal }) => api.assets.list(assetQuery, { signal }),
    enabled: canPick && kind === 'ASSET',
  });
  const resourceQuery = { branchId: branch.id, pageSize: 100 };
  const resources = useQuery({
    queryKey: queryKeys.catalog.resources(resourceQuery),
    queryFn: ({ signal }) => api.resources.list(resourceQuery, { signal }),
    enabled: canPick && kind === 'RESOURCE',
  });
  const save = useMutation({
    mutationFn: (body: BlockBody) => api.availability.blocks.create(body),
    onSuccess: (block) => {
      toast({ title: 'Time blocked', description: block.target.label });
      onDone();
      void queryClient.invalidateQueries({ queryKey: queryKeys.bookings.all });
    },
    onError: (error) => setErrors(apiFieldErrors(error)),
  });

  const list = kind === 'ASSET' ? assets : resources;
  const options =
    kind === 'ASSET'
      ? (assets.data?.items ?? [])
          .filter((asset) => asset.operationalStatus !== 'RETIRED')
          .map((asset) => ({ id: asset.id, label: `${asset.assetTag} · ${asset.product.name}` }))
      : (resources.data?.items ?? [])
          .filter((resource) => resource.status !== 'INACTIVE')
          .map((resource) => ({
            id: resource.id,
            label: `${resource.name} · ${resource.product.name}`,
          }));
  const targetError = errors.assetId ?? errors.resourceId;
  const placed = ['assetId', 'resourceId', 'startsAt', 'endsAt', 'reason'].some(
    (field) => errors[field],
  );

  function edited() {
    setErrors({});
    save.reset();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const found: Record<string, string> = {};
    if (!targetId) {
      found.resourceId = kind === 'ASSET' ? 'Choose an asset' : 'Choose a resource';
    }
    if (!period.start) found.startsAt = 'Enter when the block starts';
    if (!period.end) found.endsAt = 'Enter when the block ends';
    if (Object.keys(found).length > 0) {
      setErrors(found);
      return;
    }
    const parsed = blockSchema.safeParse({
      assetId: kind === 'ASSET' ? targetId : null,
      resourceId: kind === 'RESOURCE' ? targetId : null,
      startsAt: localInputToIso(period.start),
      endsAt: localInputToIso(period.end),
      reason,
    });
    if (!parsed.success) {
      setErrors(issueErrors(parsed.error.issues));
      return;
    }
    setErrors({});
    save.mutate(parsed.data);
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {save.isError && !placed && (
        <Alert variant="danger" title="The time was not blocked">
          {errorMessage(save.error)}
        </Alert>
      )}
      {!canPick && (
        <Alert variant="info" title="Your role cannot see assets and resources">
          There is nothing to choose from. Ask an owner or administrator for access to inventory.
        </Alert>
      )}
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field label="What to block">
          {(props) => (
            <Select
              {...props}
              value={kind}
              onChange={(event) => {
                setKind(event.target.value as Kind);
                setTargetId('');
                edited();
              }}
            >
              <option value="ASSET">An asset</option>
              <option value="RESOURCE">A resource</option>
            </Select>
          )}
        </Field>
        <Field
          label={kind === 'ASSET' ? 'Asset' : 'Resource'}
          hint={
            list.isError
              ? errorMessage(list.error)
              : (list.data?.pagination.totalPages ?? 1) > 1
                ? `The first 100 at ${branch.name} are listed.`
                : `At ${branch.name}.`
          }
          error={targetError}
        >
          {(props) => (
            <Select
              key={`${kind}-${options.length}`}
              {...props}
              value={targetId}
              disabled={!canPick || list.isPending}
              onChange={(event) => {
                setTargetId(event.target.value);
                edited();
              }}
            >
              <option value="">{canPick && list.isPending ? 'Loading…' : 'Choose…'}</option>
              {options.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="From" hint="In your own local time." error={errors.startsAt}>
          {(props) => (
            <Input
              type="datetime-local"
              {...props}
              value={period.start}
              onChange={(event) => {
                setPeriod({ ...period, start: event.target.value });
                edited();
              }}
            />
          )}
        </Field>
        <Field label="Until" error={errors.endsAt}>
          {(props) => (
            <Input
              type="datetime-local"
              {...props}
              value={period.end}
              onChange={(event) => {
                setPeriod({ ...period, end: event.target.value });
                edited();
              }}
            />
          )}
        </Field>
      </div>
      <Field
        label="Reason"
        hint="For example repairs, cleaning, or a private event."
        error={errors.reason}
      >
        {(props) => (
          <Input
            autoComplete="off"
            maxLength={200}
            {...props}
            value={reason}
            onChange={(event) => {
              setReason(event.target.value);
              edited();
            }}
          />
        )}
      </Field>
      <FormFooter pending={save.isPending} onCancel={onDone} disabled={!canPick}>
        Block time
      </FormFooter>
    </form>
  );
}
