'use client';

import type { ImportResult, ImportRowError } from '@rentflow/types';
import {
  Alert,
  Button,
  Dialog,
  Field,
  Input,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useToast,
} from '@rentflow/ui';
import { csvImportSchema, MAX_IMPORT_ROWS } from '@rentflow/validation';
import { useState } from 'react';
import { errorMessage } from '@/lib/errors';

interface CsvImportDialogProps {
  open: boolean;
  onClose: () => void;
  /** What is imported, in the plural: "products". */
  subject: string;
  /** The columns the file may hold, in the order they are documented. */
  columns: readonly string[];
  importer: (csv: string) => Promise<ImportResult>;
  /** Called after rows were created, so lists can refresh. */
  onImported: () => Promise<void> | void;
}

function ImportForm({
  subject,
  columns,
  importer,
  onImported,
  onClose,
}: Omit<CsvImportDialogProps, 'open'>) {
  const { toast } = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<readonly ImportRowError[]>([]);

  async function run() {
    if (!file) {
      setMessage('Choose a CSV file first.');
      return;
    }
    setPending(true);
    setMessage(null);
    setRowErrors([]);
    try {
      const parsed = csvImportSchema.safeParse({ csv: await file.text() });
      if (!parsed.success) {
        setMessage(parsed.error.issues[0]?.message ?? 'The file could not be read.');
        return;
      }
      const result = await importer(parsed.data.csv);
      if (result.errors.length > 0) {
        setRowErrors(result.errors);
        return;
      }
      toast({
        title: 'Import finished',
        description: `${result.created.toLocaleString()} ${subject} created.`,
      });
      await onImported();
      onClose();
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        An import is all or nothing: if any row has a problem, nothing is created and the problems
        are listed here. A file can hold up to {MAX_IMPORT_ROWS.toLocaleString()} rows.
      </p>
      <div className="flex flex-col gap-1.5 text-sm">
        <span className="font-medium">Expected columns (first row)</span>
        <code className="break-words rounded-md border border-border bg-muted px-3 py-2 text-xs">
          {columns.join(', ')}
        </code>
        <span className="text-xs text-muted-foreground">
          Add one <code>attr:&lt;key&gt;</code> column per attribute, using the attribute&apos;s
          key. Separate several choices with a semicolon.
        </span>
      </div>
      <Field label="CSV file">
        {(control) => (
          <Input
            type="file"
            accept=".csv,text/csv"
            className="h-auto py-1.5"
            disabled={pending}
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null);
              setMessage(null);
              setRowErrors([]);
            }}
            {...control}
          />
        )}
      </Field>
      {message && <Alert variant="danger">{message}</Alert>}
      {rowErrors.length > 0 && (
        <Alert
          variant="danger"
          title={`Nothing was imported: ${rowErrors.length} ${rowErrors.length === 1 ? 'problem' : 'problems'} found`}
        >
          Correct the file and import it again.
        </Alert>
      )}
      {rowErrors.length > 0 && (
        <div className="rounded-md border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Row</TableHead>
                <TableHead>Column</TableHead>
                <TableHead>Problem</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rowErrors.map((error, index) => (
                <TableRow key={index}>
                  <TableCell className="tabular-nums">{error.row}</TableCell>
                  <TableCell>{error.column ? <code>{error.column}</code> : '—'}</TableCell>
                  <TableCell>{error.message}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onClose} disabled={pending}>
          Cancel
        </Button>
        <Button onClick={() => void run()} disabled={pending || !file}>
          {pending && <Spinner />}
          Import
        </Button>
      </div>
    </div>
  );
}

/** Reads a CSV file in the browser and sends its text to an import endpoint. */
export function CsvImportDialog({ open, onClose, subject, ...rest }: CsvImportDialogProps) {
  return (
    <Dialog open={open} onClose={onClose} size="lg" title={`Import ${subject} from CSV`}>
      {open && <ImportForm subject={subject} onClose={onClose} {...rest} />}
    </Dialog>
  );
}
