'use client';

import { Button, Spinner, useToast } from '@rentflow/ui';
import { useMutation } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { downloadText } from '@/lib/download';
import { errorMessage } from '@/lib/errors';

/** Fetches a CSV export and saves it under the file name the API chose. */
export function ExportCsvButton({
  exporter,
}: {
  exporter: () => Promise<{ filename: string; csv: string }>;
}) {
  const { toast } = useToast();
  const exportCsv = useMutation({
    mutationFn: exporter,
    onSuccess: ({ filename, csv }) => downloadText(filename, csv),
    onError: (error) =>
      toast({ variant: 'error', title: 'Could not export', description: errorMessage(error) }),
  });

  return (
    <Button variant="outline" disabled={exportCsv.isPending} onClick={() => exportCsv.mutate()}>
      {exportCsv.isPending ? <Spinner /> : <Download aria-hidden="true" />}
      Export CSV
    </Button>
  );
}
