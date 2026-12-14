'use client';

import type { ContractTemplateInfo } from '@rentflow/types';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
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
  cn,
  useToast,
} from '@rentflow/ui';
import { contractTemplateSchema, type ContractTemplateBody } from '@rentflow/validation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Braces, Eye, FileSignature, History as HistoryIcon, PenLine } from 'lucide-react';
import { Fragment, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { IconCardHeader } from '@/components/icon-card-header';
import { PageHeader } from '@/components/page-header';
import { apiFieldErrors, issueErrors, type FieldErrors } from '@/components/pricing/form-issues';
import { RequirePermission } from '@/components/require-permission';
import { SubmitButton } from '@/components/submit-button';
import { api } from '@/lib/api';
import { useAuth, useTimezone } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';
import { formatTime } from '@/components/bookings/time';
import { formatDate, formatDateTime } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';

const BODY_MAX = 20_000;

/** Placeholders sorted under a heading by what they describe. */
const GROUPS: readonly { title: string; test: (key: string) => boolean }[] = [
  { title: 'Business', test: (key) => key.startsWith('business.') || key.startsWith('branch.') },
  {
    title: 'Agreement and booking',
    test: (key) => key.startsWith('contract.') || key.startsWith('booking.'),
  },
  { title: 'Customer', test: (key) => key.startsWith('customer.') },
  { title: 'Rental', test: (key) => key.startsWith('rental.') || key === 'items' },
];
const OTHER_GROUP = 'Money';

function useTemplateFields() {
  return useQuery({
    queryKey: queryKeys.rentals.templateFields,
    queryFn: ({ signal }) => api.contracts.templates.fields({ signal }),
    staleTime: 10 * 60_000,
  });
}

/** A line of the wording with each placeholder shown as a labelled chip. */
function withChips(line: string, labels: ReadonlyMap<string, string>): ReactNode[] {
  return line.split(/(\{\{[^{}]+\}\})/g).map((part, index) => {
    const match = /^\{\{([^{}]+)\}\}$/.exec(part);
    if (!match) return <Fragment key={index}>{part}</Fragment>;
    const key = match[1]!.trim();
    const label = labels.get(key);
    return (
      <span
        key={index}
        title={`{{${key}}}`}
        className={cn(
          'mx-0.5 inline-flex items-center rounded px-1.5 py-px align-baseline text-[0.8em] font-medium',
          label ? 'bg-primary/10 text-primary' : 'bg-destructive/10 text-destructive',
        )}
      >
        {label ?? `Unknown: ${key}`}
      </span>
    );
  });
}

/**
 * The wording as the customer reads it: a line starting with "# " is a heading,
 * and an empty line ends a paragraph. Placeholders show what fills them.
 */
function WordingPreview({ body }: { body: string }) {
  const fields = useTemplateFields();
  const labels = new Map((fields.data ?? []).map((field) => [field.key, field.label]));
  const blocks: ReactNode[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length === 0) return;
    const lines = paragraph;
    blocks.push(
      <p key={blocks.length} className="text-sm leading-relaxed">
        {lines.map((line, index) => (
          <Fragment key={index}>
            {index > 0 && <br />}
            {withChips(line, labels)}
          </Fragment>
        ))}
      </p>,
    );
    paragraph = [];
  };
  for (const line of body.split(/\r?\n/)) {
    if (line.startsWith('# ')) {
      flush();
      blocks.push(
        <h3 key={blocks.length} className="pt-2 text-base font-semibold first:pt-0">
          {withChips(line.slice(2), labels)}
        </h3>,
      );
    } else if (line.trim() === '') {
      flush();
    } else {
      paragraph.push(line);
    }
  }
  flush();

  return blocks.length === 0 ? (
    <p className="text-sm text-muted-foreground">There is no wording yet.</p>
  ) : (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-card px-6 py-5 shadow-sm">
      {blocks}
    </div>
  );
}

function Placeholders({ onInsert }: { onInsert?: (key: string) => void }) {
  const fields = useTemplateFields();
  const groups = fields.data
    ? [
        ...GROUPS.map((group) => ({
          title: group.title,
          fields: fields.data.filter((field) => group.test(field.key)),
        })),
        {
          title: OTHER_GROUP,
          fields: fields.data.filter((field) => !GROUPS.some((group) => group.test(field.key))),
        },
      ].filter((group) => group.fields.length > 0)
    : [];

  return (
    <Card>
      <IconCardHeader
        icon={Braces}
        title="Placeholders"
        description={
          <>
            Each is replaced with the booking&rsquo;s own details when an agreement is generated.
            {onInsert && ' Choose one to put it where the cursor is.'}
          </>
        }
      />
      {fields.data ? (
        <CardContent className="flex flex-col gap-4">
          {groups.map((group) => (
            <section key={group.title} className="flex flex-col gap-1.5">
              <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {group.title}
              </h3>
              <ul className="flex flex-col gap-1">
                {group.fields.map((field) => (
                  <li key={field.key}>
                    {onInsert ? (
                      <button
                        type="button"
                        onClick={() => onInsert(field.key)}
                        aria-label={`Insert the placeholder for ${field.label}`}
                        className="flex w-full flex-col items-start gap-0.5 rounded-md px-2 py-1 text-left text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span className="break-words">{field.label}</span>
                        <code className="break-all font-mono text-[0.7rem] text-muted-foreground">
                          {`{{${field.key}}}`}
                        </code>
                      </button>
                    ) : (
                      <span className="flex flex-col items-start gap-0.5 px-2 py-1 text-sm">
                        <span className="break-words">{field.label}</span>
                        <code className="break-all font-mono text-[0.7rem] text-muted-foreground">
                          {`{{${field.key}}}`}
                        </code>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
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
  const [mode, setMode] = useState<'write' | 'preview'>('write');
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
    setMode('write');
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
        <IconCardHeader
          icon={FileSignature}
          title={
            <span className="flex flex-wrap items-center gap-2">
              Wording in use
              {active && <Badge variant="success">Version {active.version}</Badge>}
              {active?.isDefault && <Badge variant="neutral">Built-in wording</Badge>}
              {changed && <Badge variant="warning">Unsaved changes</Badge>}
            </span>
          }
          description="Saving makes a new version. Agreements already generated keep the wording they were written with."
          aside={
            <div
              role="group"
              aria-label="Show the wording"
              className="flex w-fit gap-1 rounded-xl bg-muted p-1"
            >
              {(
                [
                  ['write', canManage ? 'Write' : 'Text', PenLine],
                  ['preview', 'Preview', Eye],
                ] as const
              ).map(([value, label, Icon]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={mode === value}
                  onClick={() => setMode(value)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    mode === value
                      ? 'bg-card text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Icon aria-hidden="true" className="size-4" />
                  {label}
                </button>
              ))}
            </div>
          }
        />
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
            <div className={cn(mode === 'preview' && 'hidden')}>
              <Field
                label="Agreement text"
                hint={
                  <>
                    A line that starts with <code className="font-mono">#</code> and a space is a
                    heading. Leave an empty line between paragraphs. {body.length.toLocaleString()}{' '}
                    of {BODY_MAX.toLocaleString()} characters.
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
            </div>
            {mode === 'preview' && (
              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-medium">How the customer reads it</span>
                <WordingPreview body={body} />
                <span className="text-xs text-muted-foreground">
                  Each highlighted part is filled in from the booking. Anything in red is not a
                  placeholder the agreement knows, and saving will be refused.
                </span>
                {bodyError && <p className="text-sm text-destructive">{bodyError}</p>}
              </div>
            )}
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
      <IconCardHeader
        icon={HistoryIcon}
        title="Version history"
        description="Newest first. Older versions can be read but not changed."
        aside={
          <Badge>
            {versions.length} {versions.length === 1 ? 'version' : 'versions'}
          </Badge>
        }
      />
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
                <span className="flex flex-col">
                  <span>{formatDate(template.createdAt, timezone)}</span>
                  <span className="text-xs text-muted-foreground">
                    {formatTime(template.createdAt, timezone)}
                  </span>
                </span>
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
        {viewing && <WordingPreview body={viewing.body} />}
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
