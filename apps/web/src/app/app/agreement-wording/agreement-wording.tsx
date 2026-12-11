'use client';

import type { ContractTemplateInfo } from '@rentflow/types';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Dialog,
  Field,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
  useToast,
} from '@rentflow/ui';
import { contractTemplateSchema, type ContractTemplateBody } from '@rentflow/validation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type FormEvent } from 'react';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { PageHeader } from '@/components/page-header';
import { apiFieldErrors, issueErrors, type FieldErrors } from '@/components/pricing/form-issues';
import { RequirePermission } from '@/components/require-permission';
import { SubmitButton } from '@/components/submit-button';
import { api } from '@/lib/api';
import { useAuth, useTimezone } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';

const BODY_MAX = 20_000;

function Placeholders({ onInsert }: { onInsert?: (key: string) => void }) {
  const fields = useQuery({
    queryKey: queryKeys.rentals.templateFields,
    queryFn: ({ signal }) => api.contracts.templates.fields({ signal }),
    staleTime: 10 * 60_000,
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Placeholders</CardTitle>
        <CardDescription>
          Each is replaced with the booking&rsquo;s own details when an agreement is generated.
          {onInsert && ' Choose one to put it where the cursor is.'}
        </CardDescription>
      </CardHeader>
      {fields.data ? (
        <CardContent>
          <ul className="flex flex-col gap-2">
            {fields.data.map((field) => (
              <li key={field.key} className="flex flex-col items-start gap-0.5 text-sm">
                {onInsert ? (
                  <button
                    type="button"
                    onClick={() => onInsert(field.key)}
                    aria-label={`Insert the placeholder for ${field.label}`}
                    className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-xs hover:border-primary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {`{{${field.key}}}`}
                  </button>
                ) : (
                  <code className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-xs">
                    {`{{${field.key}}}`}
                  </code>
                )}
                <span className="text-xs text-muted-foreground">{field.label}</span>
              </li>
            ))}
          </ul>
        </CardContent>
      ) : fields.isPending ? (
        <RowsSkeleton label="Loading the placeholders" rows={6} />
      ) : (
        <ErrorState
          subject="the placeholders"
          error={fields.error}
          onRetry={() => void fields.refetch()}
          retrying={fields.isFetching}
        />
      )}
    </Card>
  );
}

function Editor({
  active,
  canManage,
}: {
  active: ContractTemplateInfo | undefined;
  canManage: boolean;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const textarea = useRef<HTMLTextAreaElement>(null);
  const [name, setName] = useState(active?.name ?? '');
  const [body, setBody] = useState(active?.body ?? '');
  const [errors, setErrors] = useState<FieldErrors>({});
  const changed = name !== (active?.name ?? '') || body !== (active?.body ?? '');

  const save = useMutation({
    mutationFn: (input: ContractTemplateBody) => api.contracts.templates.save(input),
    onSuccess: async (saved) => {
      toast({ title: 'Agreement wording saved', description: `Version ${saved.version}` });
      await queryClient.invalidateQueries({ queryKey: queryKeys.rentals.templates });
    },
    onError: (error) => setErrors(apiFieldErrors(error)),
  });
  // A refusal that names no field, such as an unknown placeholder, is shown under the text.
  const bodyError =
    errors.body ?? (save.isError && !errors.name ? errorMessage(save.error) : undefined);

  function insert(key: string) {
    const element = textarea.current;
    const token = `{{${key}}}`;
    const start = element?.selectionStart ?? body.length;
    const end = element?.selectionEnd ?? body.length;
    setBody(body.slice(0, start) + token + body.slice(end));
    setErrors({});
    save.reset();
    // Put the cursor after what was inserted, once the new text is in the box.
    requestAnimationFrame(() => {
      element?.focus();
      element?.setSelectionRange(start + token.length, start + token.length);
    });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    save.reset();
    const parsed = contractTemplateSchema.safeParse({ name, body });
    if (!parsed.success) {
      setErrors(issueErrors(parsed.error.issues));
      return;
    }
    setErrors({});
    save.mutate(parsed.data);
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2">
            Wording in use
            {active && <Badge variant="success">Version {active.version}</Badge>}
            {active?.isDefault && <Badge variant="neutral">Built-in wording</Badge>}
          </CardTitle>
          <CardDescription>
            Saving makes a new version. Agreements already generated keep the wording they were
            written with.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} noValidate className="flex flex-col gap-4">
            {!canManage && (
              <Alert variant="info">
                You can read the wording. Changing it needs a role that manages agreements.
              </Alert>
            )}
            <Field label="Name" error={errors.name}>
              {(props) => (
                <Input
                  maxLength={80}
                  autoComplete="off"
                  readOnly={!canManage}
                  {...props}
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value);
                    setErrors({});
                  }}
                />
              )}
            </Field>
            <Field
              label="Agreement text"
              hint={
                <>
                  A line that starts with <code className="font-mono">#</code> and a space is a
                  heading. Leave an empty line between paragraphs. {body.length.toLocaleString()} of{' '}
                  {BODY_MAX.toLocaleString()} characters.
                </>
              }
              error={bodyError}
            >
              {(props) => (
                <Textarea
                  ref={textarea}
                  rows={24}
                  spellCheck
                  readOnly={!canManage}
                  className="h-auto font-mono text-xs leading-relaxed"
                  {...props}
                  value={body}
                  onChange={(event) => {
                    setBody(event.target.value);
                    setErrors({});
                    save.reset();
                  }}
                />
              )}
            </Field>
            {canManage && (
              <div className="flex flex-wrap items-center justify-end gap-3">
                {changed && (
                  <Button
                    variant="ghost"
                    disabled={save.isPending}
                    onClick={() => {
                      setName(active?.name ?? '');
                      setBody(active?.body ?? '');
                      setErrors({});
                      save.reset();
                    }}
                  >
                    Discard changes
                  </Button>
                )}
                <SubmitButton pending={save.isPending} disabled={!changed}>
                  Save as a new version
                </SubmitButton>
              </div>
            )}
          </form>
        </CardContent>
      </Card>
      <Placeholders onInsert={canManage ? insert : undefined} />
    </div>
  );
}

function History({ templates }: { templates: ContractTemplateInfo[] }) {
  const timezone = useTimezone();
  const [viewing, setViewing] = useState<ContractTemplateInfo | null>(null);
  const versions = [...templates].sort((a, b) => b.version - a.version);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Version history</CardTitle>
        <CardDescription>Newest first. Older versions can be read but not changed.</CardDescription>
      </CardHeader>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Version</TableHead>
            <TableHead>Name</TableHead>
            <TableHead>Saved</TableHead>
            <TableHead>By</TableHead>
            <TableHead className="text-right">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {versions.map((template) => (
            <TableRow key={template.id}>
              <TableCell className="whitespace-nowrap">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-medium tabular-nums">{template.version}</span>
                  {template.isActive && <Badge variant="success">In use</Badge>}
                </span>
              </TableCell>
              <TableCell className="break-words">{template.name}</TableCell>
              <TableCell className="whitespace-nowrap">
                {formatDateTime(template.createdAt, timezone)}
              </TableCell>
              <TableCell>
                {template.createdBy?.name ?? (template.isDefault ? 'Built in' : '—')}
              </TableCell>
              <TableCell className="text-right">
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`View version ${template.version}`}
                  onClick={() => setViewing(template)}
                >
                  View
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Dialog
        open={viewing !== null}
        onClose={() => setViewing(null)}
        size="lg"
        title={viewing ? `Version ${viewing.version}: ${viewing.name}` : ''}
        description={
          viewing
            ? `Saved ${formatDateTime(viewing.createdAt, timezone)}${viewing.isActive ? ' · in use' : ''}`
            : undefined
        }
      >
        {viewing && (
          <pre
            tabIndex={0}
            className="whitespace-pre-wrap break-words rounded-md border border-border bg-muted p-3 font-mono text-xs leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {viewing.body}
          </pre>
        )}
      </Dialog>
    </Card>
  );
}

function WordingView({ canManage }: { canManage: boolean }) {
  const templates = useQuery({
    queryKey: queryKeys.rentals.templates,
    queryFn: ({ signal }) => api.contracts.templates.list({ signal }),
  });

  if (!templates.data) {
    return (
      <Card>
        {templates.isPending ? (
          <RowsSkeleton label="Loading the agreement wording" rows={8} />
        ) : (
          <ErrorState
            subject="the agreement wording"
            error={templates.error}
            onRetry={() => void templates.refetch()}
            retrying={templates.isFetching}
          />
        )}
      </Card>
    );
  }

  const active = templates.data.find((template) => template.isActive);
  return (
    <>
      {/* A newly saved version becomes the one being edited. */}
      <Editor key={active?.id ?? 'none'} active={active} canManage={canManage} />
      {templates.data.length > 0 && <History templates={templates.data} />}
    </>
  );
}

export function AgreementWording() {
  const { can } = useAuth();
  return (
    <>
      <PageHeader
        title="Agreement wording"
        description="The text every rental agreement is written from. The customer reads it at the hand-over and you record that they accepted it."
      />
      <RequirePermission permission="contracts.manage">
        <WordingView canManage={can('contracts.manage')} />
      </RequirePermission>
    </>
  );
}
