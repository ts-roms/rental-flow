'use client';

import {
  CUSTOMER_DOCUMENT_TYPE_LABELS,
  type CustomerDocumentInfo,
  type CustomerDocumentType,
} from '@rentflow/types';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  Dialog,
  EmptyState,
  Field,
  Input,
  Select,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useToast,
} from '@rentflow/ui';
import { customerDocumentSchema } from '@rentflow/validation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileCheck2, IdCard, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { ConfirmAction } from '@/components/catalog/confirm-action';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { OpenDocumentButton } from '@/components/documents/document-chip';
import {
  acceptedTypes,
  fileProblem,
  formatBytes,
  UploadError,
  useUpload,
} from '@/components/documents/use-upload';
import { FormFooter } from '@/components/inventory/form-footer';
import { apiFieldErrors, issueErrors, type FieldErrors } from '@/components/pricing/form-issues';
import { api } from '@/lib/api';
import { useTimezone } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';
import { formatCalendarDate, formatDateTime } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';

const TYPES: readonly CustomerDocumentType[] = [
  'GOVERNMENT_ID',
  'DRIVERS_LICENSE',
  'PASSPORT',
  'PROOF_OF_ADDRESS',
  'OTHER',
];

const detailsSchema = customerDocumentSchema.omit({ documentId: true });

/** Refreshes what shows a customer's documents: this page and the hand-over screen. */
function useDocumentsChanged(customerId: string) {
  const queryClient = useQueryClient();
  return (documents?: CustomerDocumentInfo[]) => {
    if (documents) queryClient.setQueryData(queryKeys.customers.documents(customerId), documents);
    else
      void queryClient.invalidateQueries({ queryKey: queryKeys.customers.documents(customerId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.rentals.all });
  };
}

function AddDocumentForm({ customerId, onDone }: { customerId: string; onDone: () => void }) {
  const { toast } = useToast();
  const upload = useUpload({ kind: 'CUSTOMER_DOCUMENT', customerId });
  const changed = useDocumentsChanged(customerId);
  const [file, setFile] = useState<File | null>(null);
  const [type, setType] = useState<CustomerDocumentType>('GOVERNMENT_ID');
  const [label, setLabel] = useState('');
  const [referenceHint, setReferenceHint] = useState('');
  const [expiresOn, setExpiresOn] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [stage, setStage] = useState<'idle' | 'uploading' | 'saving'>('idle');
  const [failure, setFailure] = useState<string>();
  const pending = stage !== 'idle';

  async function submit(event: FormEvent) {
    event.preventDefault();
    setFailure(undefined);
    const parsed = detailsSchema.safeParse({
      type,
      label,
      referenceHint,
      expiresOn: expiresOn || null,
    });
    const found: Record<string, string> = parsed.success
      ? {}
      : { ...issueErrors(parsed.error.issues) };
    if (!file) found.file = 'Choose the file to upload';
    else {
      const problem = fileProblem(file, 'CUSTOMER_DOCUMENT');
      if (problem) found.file = problem;
    }
    setErrors(found);
    if (!parsed.success || !file || Object.keys(found).length > 0) return;

    let documentId: string | undefined;
    try {
      setStage('uploading');
      documentId = (await upload(file)).id;
      setStage('saving');
      const documents = await api.customerDocuments.add(customerId, {
        ...parsed.data,
        documentId,
      });
      toast({
        title: 'Document added',
        description: label.trim() || CUSTOMER_DOCUMENT_TYPE_LABELS[type],
      });
      changed(documents);
      onDone();
    } catch (error) {
      // A file that was uploaded but not filed with the customer is taken away again.
      if (documentId && !(error instanceof UploadError)) {
        void api.documents.remove(documentId).catch(() => undefined);
      }
      const fields = apiFieldErrors(error);
      setErrors(fields);
      if (Object.keys(fields).length === 0) {
        setFailure(
          error instanceof UploadError
            ? error.message
            : errorMessage(error, 'The document was not added.'),
        );
      }
      setStage('idle');
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-4">
      {failure && (
        <Alert variant="danger" title="The document was not added">
          {failure}
        </Alert>
      )}
      <Field
        label="File"
        hint={
          file
            ? `${file.name} · ${formatBytes(file.size)}`
            : 'A JPEG, PNG, or WebP picture, or a PDF, up to 10 MB.'
        }
        error={errors.file ?? errors.documentId}
      >
        {(props) => (
          <Input
            type="file"
            accept={acceptedTypes('CUSTOMER_DOCUMENT').join(',')}
            disabled={pending}
            className="h-auto py-1.5 file:mr-3 file:rounded file:border-0 file:bg-muted file:px-2 file:py-1 file:text-sm file:font-medium"
            {...props}
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null);
              setErrors(({ file: _file, ...rest }) => rest);
            }}
          />
        )}
      </Field>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field label="Kind of document" error={errors.type}>
          {(props) => (
            <Select
              disabled={pending}
              {...props}
              value={type}
              onChange={(event) => setType(event.target.value as CustomerDocumentType)}
            >
              {TYPES.map((value) => (
                <option key={value} value={value}>
                  {CUSTOMER_DOCUMENT_TYPE_LABELS[value]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field
          label="Label (optional)"
          hint="For example “PhilSys ID” or “Electric bill”."
          error={errors.label}
        >
          {(props) => (
            <Input
              maxLength={80}
              autoComplete="off"
              disabled={pending}
              {...props}
              value={label}
              onChange={(event) => setLabel(event.target.value)}
            />
          )}
        </Field>
        <Field
          label="Last characters of the number (optional)"
          hint="At most 8, to tell documents apart. The full number is never stored, so do not type it."
          error={errors.referenceHint}
        >
          {(props) => (
            <Input
              maxLength={8}
              autoComplete="off"
              disabled={pending}
              {...props}
              value={referenceHint}
              onChange={(event) => setReferenceHint(event.target.value)}
            />
          )}
        </Field>
        <Field label="Expires on (optional)" error={errors.expiresOn}>
          {(props) => (
            <Input
              type="date"
              disabled={pending}
              {...props}
              value={expiresOn}
              onChange={(event) => setExpiresOn(event.target.value)}
            />
          )}
        </Field>
      </div>
      {pending && (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner />
          {stage === 'uploading' ? 'Uploading the file…' : 'Filing it with the customer…'}
        </p>
      )}
      <FormFooter pending={pending} onCancel={onDone}>
        Add document
      </FormFooter>
    </form>
  );
}

function DocumentRow({
  customerId,
  document,
  canManage,
  onRemove,
}: {
  customerId: string;
  document: CustomerDocumentInfo;
  canManage: boolean;
  onRemove: () => void;
}) {
  const timezone = useTimezone();
  const { toast } = useToast();
  const changed = useDocumentsChanged(customerId);
  const name = document.label || CUSTOMER_DOCUMENT_TYPE_LABELS[document.type];
  const verified = document.verifiedAt !== null;
  const toggle = useMutation({
    mutationFn: () =>
      verified
        ? api.customerDocuments.unverify(customerId, document.id)
        : api.customerDocuments.verify(customerId, document.id),
    onSuccess: (documents) => {
      toast({ title: verified ? 'Verification undone' : 'Document verified', description: name });
      changed(documents);
    },
    onError: (error) =>
      toast({
        variant: 'error',
        title: verified ? 'The verification was not undone' : 'The document was not verified',
        description: errorMessage(error),
      }),
  });

  return (
    <TableRow>
      <TableCell>
        <span className="font-medium">{CUSTOMER_DOCUMENT_TYPE_LABELS[document.type]}</span>
        {document.label && (
          <span className="block break-words text-sm text-muted-foreground">{document.label}</span>
        )}
      </TableCell>
      <TableCell className="whitespace-nowrap">
        {document.referenceHint ? (
          <span className="font-mono text-sm">…{document.referenceHint}</span>
        ) : (
          '—'
        )}
      </TableCell>
      <TableCell className="whitespace-nowrap">
        {document.expiresOn ? (
          <span className="flex flex-wrap items-center gap-2">
            {formatCalendarDate(document.expiresOn)}
            {document.expired && <Badge variant="danger">Expired</Badge>}
          </span>
        ) : (
          'No expiry'
        )}
      </TableCell>
      <TableCell>
        {document.verifiedAt ? (
          <>
            <Badge variant="success">Verified</Badge>
            <span className="mt-1 block text-xs text-muted-foreground">
              {document.verifiedBy?.name ?? 'Someone no longer on the team'} ·{' '}
              {formatDateTime(document.verifiedAt, timezone)}
            </span>
          </>
        ) : (
          <Badge variant="warning">Not verified</Badge>
        )}
      </TableCell>
      <TableCell>
        <span className="flex flex-wrap items-center justify-end gap-2">
          <OpenDocumentButton document={document.document}>
            <Download aria-hidden="true" className="size-4" />
            <span>
              Download<span className="sr-only"> {name}</span>
            </span>
          </OpenDocumentButton>
          {canManage && (
            <>
              <Button
                variant="outline"
                size="sm"
                disabled={toggle.isPending}
                aria-label={verified ? `Undo the verification of ${name}` : `Verify ${name}`}
                onClick={() => toggle.mutate()}
              >
                {toggle.isPending && <Spinner />}
                {verified ? 'Undo verify' : 'Verify'}
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="text-destructive"
                aria-label={`Remove ${name}`}
                onClick={onRemove}
              >
                Remove
              </Button>
            </>
          )}
        </span>
      </TableCell>
    </TableRow>
  );
}

/** A customer's identity and other documents, with their files kept private. */
export function CustomerDocuments({
  customerId,
  canManage,
}: {
  customerId: string;
  canManage: boolean;
}) {
  const changed = useDocumentsChanged(customerId);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<CustomerDocumentInfo | null>(null);
  const documents = useQuery({
    queryKey: queryKeys.customers.documents(customerId),
    queryFn: ({ signal }) => api.customerDocuments.list(customerId, { signal }),
  });

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start gap-3 space-y-0">
        <span
          aria-hidden="true"
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"
        >
          <IdCard className="size-5" />
        </span>
        <div className="flex min-w-48 flex-1 flex-col gap-0.5">
          <CardTitle className="text-base leading-tight">Documents</CardTitle>
          <CardDescription>
            IDs and other papers checked before a hand-over. Files are private: each one opens
            through a short-lived link, and every opening is recorded.
          </CardDescription>
        </div>
        {canManage && (
          <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
            <Plus aria-hidden="true" />
            Add document
          </Button>
        )}
      </CardHeader>

      {documents.data ? (
        documents.data.length === 0 ? (
          <EmptyState
            icon={<FileCheck2 />}
            title="No documents on file"
            description={
              canManage
                ? 'Add an ID or another document so it can be checked at the hand-over.'
                : 'Nothing has been added for this customer.'
            }
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Document</TableHead>
                <TableHead>Number ends in</TableHead>
                <TableHead>Expires</TableHead>
                <TableHead>Verified</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {documents.data.map((document) => (
                <DocumentRow
                  key={document.id}
                  customerId={customerId}
                  document={document}
                  canManage={canManage}
                  onRemove={() => setRemoving(document)}
                />
              ))}
            </TableBody>
          </Table>
        )
      ) : documents.isPending ? (
        <RowsSkeleton label="Loading the documents" />
      ) : (
        <ErrorState
          subject="the documents"
          error={documents.error}
          onRetry={() => void documents.refetch()}
          retrying={documents.isFetching}
        />
      )}

      <Dialog
        open={adding}
        onClose={() => setAdding(false)}
        size="lg"
        title="Add a document"
        description="Upload a scan or photograph and say what it is."
      >
        {adding && <AddDocumentForm customerId={customerId} onDone={() => setAdding(false)} />}
      </Dialog>
      <ConfirmAction
        target={removing}
        onClose={() => setRemoving(null)}
        title="Remove this document?"
        description={(document) =>
          `${document.label || CUSTOMER_DOCUMENT_TYPE_LABELS[document.type]} and its file are removed from this customer. This cannot be undone.`
        }
        confirmLabel="Remove document"
        action={(document) => api.customerDocuments.remove(customerId, document.id)}
        success={(document) => ({
          title: 'Document removed',
          description: document.label || CUSTOMER_DOCUMENT_TYPE_LABELS[document.type],
        })}
        onSuccess={() => changed()}
        invalidate={queryKeys.customers.documents(customerId)}
      />
    </Card>
  );
}
