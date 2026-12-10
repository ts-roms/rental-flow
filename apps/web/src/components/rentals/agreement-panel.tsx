'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { ContractInfo } from '@rentflow/types';
import {
  Alert,
  Button,
  ConfirmDialog,
  Dialog,
  Field,
  Input,
  Select,
  Spinner,
  Textarea,
  useToast,
} from '@rentflow/ui';
import { contractAcknowledgeSchema, type ContractAcknowledgeInput } from '@rentflow/validation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { OpenDocumentButton } from '@/components/documents/document-chip';
import { FormFooter } from '@/components/inventory/form-footer';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { errorMessage, reportFormError } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';
import { ContractStatusBadge } from './labels';

const METHOD_LABELS = {
  IN_PERSON: 'In person, at the counter',
  REMOTE: 'Remotely, by phone or message',
} as const;

/** One agreement: its number, status, who accepted it, and a way to open the file. */
export function AgreementSummary({
  contract,
  timezone,
}: {
  contract: ContractInfo;
  timezone: string | undefined;
}) {
  const accepted = contract.acknowledgment;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-medium">{contract.number}</span>
        <ContractStatusBadge status={contract.status} />
        <OpenDocumentButton document={contract.document}>
          <Download aria-hidden="true" className="size-4" />
          Download
        </OpenDocumentButton>
      </div>
      <p className="text-xs text-muted-foreground">
        Generated {formatDateTime(contract.createdAt, timezone)}
        {contract.createdBy && ` by ${contract.createdBy.name}`} · wording version{' '}
        {contract.templateVersion}
      </p>
      {accepted && contract.acknowledgedAt && (
        <div className="text-sm">
          <p>
            {accepted.signerName} accepted it{' '}
            {accepted.method === 'IN_PERSON' ? 'in person' : 'remotely'} on{' '}
            {formatDateTime(contract.acknowledgedAt, timezone)}.
          </p>
          <p className="text-xs text-muted-foreground">
            Recorded by {accepted.recordedBy?.name ?? 'someone no longer on the team'}. This is a
            record that the customer accepted the agreement, not an electronic signature.
          </p>
          {accepted.note && (
            <p className="mt-1 whitespace-pre-wrap break-words text-xs text-muted-foreground">
              Note: {accepted.note}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function AcknowledgeForm({
  contract,
  defaultName,
  onDone,
}: {
  contract: ContractInfo;
  defaultName: string;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof contractAcknowledgeSchema>, unknown, ContractAcknowledgeInput>({
    resolver: zodResolver(contractAcknowledgeSchema),
    defaultValues: { signerName: defaultName, method: 'IN_PERSON', note: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const saved = await api.contracts.acknowledge(contract.id, values);
      toast({ title: 'Acknowledgment recorded', description: saved.number });
      onDone();
      await queryClient.invalidateQueries({ queryKey: queryKeys.rentals.all });
    } catch (error) {
      reportFormError(error, setError, { fields: ['signerName', 'method', 'note'] });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <Alert variant="info">
        This records that the customer read the agreement and said they accept it. It is not an
        electronic signature.
      </Alert>
      <Field
        label="Name of the person who accepted"
        hint="The customer, or the person collecting for them."
        error={errors.signerName?.message}
      >
        {(props) => (
          <Input maxLength={120} autoComplete="off" {...props} {...register('signerName')} />
        )}
      </Field>
      <Field label="How they accepted" error={errors.method?.message}>
        {(props) => (
          <Select {...props} {...register('method')}>
            <option value="IN_PERSON">{METHOD_LABELS.IN_PERSON}</option>
            <option value="REMOTE">{METHOD_LABELS.REMOTE}</option>
          </Select>
        )}
      </Field>
      <Field
        label="Note (optional)"
        hint="For example how they confirmed, or which ID you checked."
        error={errors.note?.message}
      >
        {(props) => <Textarea rows={2} maxLength={300} {...props} {...register('note')} />}
      </Field>
      <FormFooter pending={isSubmitting} onCancel={onDone}>
        Record acknowledgment
      </FormFooter>
    </form>
  );
}

type Reissue = 'regenerate' | 'replace';

interface AgreementPanelProps {
  bookingId: string;
  contract: ContractInfo | null;
  /** Suggested as the name of the person accepting. */
  customerName: string;
  timezone: string | undefined;
}

/**
 * The agreement of a booking at the rental desk: generate it, open it, record
 * that the customer accepted it, or generate it again.
 */
export function AgreementPanel({
  bookingId,
  contract,
  customerName,
  timezone,
}: AgreementPanelProps) {
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [acknowledging, setAcknowledging] = useState(false);
  const [reissue, setReissue] = useState<Reissue | null>(null);
  const canProcess = can('rentals.process');
  const canManage = can('rentals.manage');
  const current = contract && contract.status !== 'VOID' ? contract : null;

  const issue = useMutation({
    mutationFn: (replaceAcknowledged: boolean) =>
      api.contracts.issue(bookingId, { replaceAcknowledged }),
    onSuccess: async (saved) => {
      toast({ title: 'Agreement generated', description: saved.number });
      setReissue(null);
      await queryClient.invalidateQueries({ queryKey: queryKeys.rentals.all });
    },
  });

  function closeReissue() {
    setReissue(null);
    issue.reset();
  }

  return (
    <div className="flex flex-col gap-3">
      {issue.isError && reissue === null && (
        <Alert variant="danger" title="The agreement was not generated">
          {errorMessage(issue.error)}
        </Alert>
      )}

      {current ? (
        <AgreementSummary contract={current} timezone={timezone} />
      ) : (
        <p className="text-sm text-muted-foreground">
          No agreement has been generated for this booking yet. It is written from your agreement
          wording with this booking&rsquo;s details filled in.
        </p>
      )}

      {canProcess && (
        <div className="flex flex-wrap gap-2">
          {!current && (
            <Button onClick={() => issue.mutate(false)} disabled={issue.isPending}>
              {issue.isPending && <Spinner />}
              Generate agreement
            </Button>
          )}
          {current?.status === 'ISSUED' && (
            <>
              <Button onClick={() => setAcknowledging(true)}>Record acknowledgment</Button>
              <Button variant="outline" onClick={() => setReissue('regenerate')}>
                Regenerate
              </Button>
            </>
          )}
          {current?.status === 'ACKNOWLEDGED' && canManage && (
            <Button
              variant="outline"
              className="text-destructive"
              onClick={() => setReissue('replace')}
            >
              Replace
            </Button>
          )}
        </div>
      )}

      {current && (
        <Dialog
          open={acknowledging}
          onClose={() => setAcknowledging(false)}
          title="Record acknowledgment"
          description={`Agreement ${current.number}`}
        >
          {acknowledging && (
            <AcknowledgeForm
              contract={current}
              defaultName={customerName}
              onDone={() => setAcknowledging(false)}
            />
          )}
        </Dialog>
      )}

      <ConfirmDialog
        open={reissue !== null}
        destructive={reissue === 'replace'}
        title={reissue === 'replace' ? 'Replace the acknowledged agreement?' : 'Generate it again?'}
        description={
          reissue === 'replace'
            ? `The customer has already accepted ${current?.number ?? 'this agreement'}. A new agreement is written from the booking as it is now, the accepted one is kept on file as replaced, and the customer has to accept the new one.`
            : `${current?.number ?? 'This agreement'} is kept on file as replaced and a new one is written from the booking as it is now.`
        }
        confirmLabel={reissue === 'replace' ? 'Replace agreement' : 'Generate again'}
        pending={issue.isPending}
        error={issue.isError ? errorMessage(issue.error) : undefined}
        onCancel={closeReissue}
        onConfirm={() => issue.mutate(reissue === 'replace')}
      />
    </div>
  );
}
