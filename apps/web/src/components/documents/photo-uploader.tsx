'use client';

import type { DocumentInfo } from '@rentflow/types';
import { Button, Spinner } from '@rentflow/ui';
import { Camera } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { DocumentChip } from './document-chip';
import { acceptedTypes, UploadError, useUpload } from './use-upload';

interface PhotoUploaderProps {
  /** The booking the photographs belong to. */
  bookingId: string;
  /** Names what is photographed, for assistive technology: "TOY-001". */
  subject: string;
  value: readonly DocumentInfo[];
  onChange: (next: DocumentInfo[]) => void;
  max?: number;
  disabled?: boolean;
  /**
   * Tells the form that uploads are running, so it can wait before submitting.
   * It is called again whenever the function changes, so it must tolerate repeats.
   */
  onBusyChange?: (busy: boolean) => void;
}

interface Failure {
  key: number;
  fileName: string;
  message: string;
}

/**
 * Inspection photographs for one unit. Each picture is uploaded as soon as it
 * is chosen and can be removed again until the inspection is saved.
 */
export function PhotoUploader({
  bookingId,
  subject,
  value,
  onChange,
  max = 20,
  disabled = false,
  onBusyChange,
}: PhotoUploaderProps) {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const upload = useUpload({ kind: 'INSPECTION_PHOTO', bookingId });
  const [uploading, setUploading] = useState<string[]>([]);
  const [failures, setFailures] = useState<Failure[]>([]);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const nextKey = useRef(1);
  // Several uploads finish independently; each must add to the latest list.
  const latest = useRef<DocumentInfo[]>([...value]);
  latest.current = [...value];

  const busy = uploading.length > 0;
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);

  const room = max - value.length - uploading.length;

  function fail(fileName: string, message: string) {
    setFailures((current) => [...current, { key: nextKey.current++, fileName, message }]);
  }

  async function add(files: File[]) {
    setFailures([]);
    const accepted = files.slice(0, Math.max(room, 0));
    for (const file of files.slice(accepted.length)) {
      fail(file.name, `At most ${max} photographs per unit.`);
    }
    if (accepted.length === 0) return;

    setUploading((current) => [...current, ...accepted.map((file) => file.name)]);
    await Promise.all(
      accepted.map(async (file) => {
        try {
          const document = await upload(file);
          latest.current = [...latest.current, document];
          onChange(latest.current);
        } catch (error) {
          fail(
            file.name,
            error instanceof UploadError ? error.message : 'The photograph was not uploaded.',
          );
        } finally {
          setUploading((current) => {
            const index = current.indexOf(file.name);
            return index < 0 ? current : current.filter((_, at) => at !== index);
          });
        }
      }),
    );
  }

  async function remove(document: DocumentInfo) {
    setRemovingId(document.id);
    try {
      await api.documents.remove(document.id);
      latest.current = latest.current.filter((other) => other.id !== document.id);
      onChange(latest.current);
    } catch (error) {
      fail(document.fileName, errorMessage(error, 'The photograph was not removed.'));
    } finally {
      setRemovingId(null);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <input
        ref={input}
        id={inputId}
        type="file"
        multiple
        accept={acceptedTypes('INSPECTION_PHOTO').join(',')}
        className="sr-only"
        tabIndex={-1}
        aria-label={`Add photographs of ${subject}`}
        disabled={disabled}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          // Cleared so that choosing the same file again is noticed.
          event.target.value = '';
          if (files.length > 0) void add(files);
        }}
      />
      {(value.length > 0 || uploading.length > 0) && (
        <ul className="flex flex-wrap gap-2" aria-label={`Photographs of ${subject}`}>
          {value.map((document) => (
            <li key={document.id} className="max-w-full">
              <DocumentChip
                document={document}
                removing={removingId === document.id}
                onRemove={disabled ? undefined : () => void remove(document)}
              />
            </li>
          ))}
          {uploading.map((fileName, index) => (
            <li
              key={`${fileName}-${index}`}
              role="status"
              className="inline-flex max-w-full items-center gap-2 rounded-md border border-dashed border-border px-2.5 py-1 text-sm text-muted-foreground"
            >
              <Spinner />
              <span className="truncate">Uploading {fileName}…</span>
            </li>
          ))}
        </ul>
      )}
      {failures.length > 0 && (
        <ul role="alert" className="flex flex-col gap-0.5 text-xs font-medium text-destructive">
          {failures.map((failure) => (
            <li key={failure.key}>
              {failure.fileName}: {failure.message}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="outline"
          size="sm"
          disabled={disabled || room <= 0}
          onClick={() => input.current?.click()}
        >
          <Camera aria-hidden="true" />
          Add photographs
        </Button>
        <span className="text-xs text-muted-foreground">
          JPEG, PNG, or WebP, up to 10 MB each. {value.length} of {max} added.
        </span>
      </div>
    </div>
  );
}
