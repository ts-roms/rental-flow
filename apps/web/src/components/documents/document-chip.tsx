'use client';

import type { DocumentInfo } from '@rentflow/types';
import { Spinner, useToast } from '@rentflow/ui';
import { FileText, Image as ImageIcon, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { formatBytes } from './use-upload';

/**
 * Opens a private file. The link is asked for at the moment of the click,
 * because it lives for about two minutes and every request is recorded; it is
 * never kept or fetched ahead of time.
 */
export function useOpenDocument() {
  const { toast } = useToast();
  const [openingId, setOpeningId] = useState<string | null>(null);

  async function open(document: Pick<DocumentInfo, 'id' | 'fileName'>) {
    // The tab is opened during the click itself, so the browser does not block it.
    const tab = window.open('', '_blank');
    if (tab) tab.opener = null;
    setOpeningId(document.id);
    try {
      const link = await api.documents.download(document.id);
      if (tab) tab.location.replace(link.url);
      else window.location.assign(link.url);
    } catch (error) {
      tab?.close();
      toast({
        variant: 'error',
        title: 'The file could not be opened',
        description: errorMessage(error),
      });
    } finally {
      setOpeningId(null);
    }
  }

  return { open, openingId };
}

/** A button that opens a private file in a new tab. */
export function OpenDocumentButton({
  document,
  children,
  className = '',
}: {
  document: Pick<DocumentInfo, 'id' | 'fileName'>;
  children: ReactNode;
  className?: string;
}) {
  const { open, openingId } = useOpenDocument();
  const opening = openingId === document.id;
  return (
    <button
      type="button"
      disabled={opening}
      onClick={() => void open(document)}
      className={`inline-flex items-center gap-1.5 rounded text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 ${className}`}
    >
      {opening && <Spinner />}
      {children}
    </button>
  );
}

/**
 * A file shown by name and size. Clicking it opens the file; nothing is
 * loaded before that, so no picture preview is shown.
 */
export function DocumentChip({
  document,
  onRemove,
  removing = false,
}: {
  document: DocumentInfo;
  /** Shows a remove button. Leave out for files that can no longer be removed. */
  onRemove?: () => void;
  removing?: boolean;
}) {
  const { open, openingId } = useOpenDocument();
  const opening = openingId === document.id;
  const Icon = document.mimeType.startsWith('image/') ? ImageIcon : FileText;

  return (
    <span className="inline-flex max-w-full items-center rounded-md border border-border bg-muted text-sm">
      <button
        type="button"
        disabled={opening || removing}
        onClick={() => void open(document)}
        aria-label={`Open ${document.fileName} (${formatBytes(document.sizeBytes)})`}
        className="flex min-w-0 items-center gap-2 rounded-md px-2.5 py-1 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
      >
        {opening ? (
          <Spinner />
        ) : (
          <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        )}
        <span className="truncate font-medium">{document.fileName}</span>
        <span className="shrink-0 text-xs text-muted-foreground">
          {formatBytes(document.sizeBytes)}
        </span>
      </button>
      {onRemove && (
        <button
          type="button"
          disabled={removing}
          onClick={onRemove}
          aria-label={`Remove ${document.fileName}`}
          className="mr-1 rounded p-0.5 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          {removing ? <Spinner /> : <X aria-hidden="true" className="size-3.5" />}
        </button>
      )}
    </span>
  );
}
