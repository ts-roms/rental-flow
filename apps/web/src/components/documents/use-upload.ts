'use client';

import type { DocumentInfo, UploadKind } from '@rentflow/types';
import { UPLOAD_MIME_TYPES } from '@rentflow/validation';
import { useCallback } from 'react';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

/** The largest file the screens accept. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

const IMAGE_TYPES: readonly string[] = ['image/jpeg', 'image/png', 'image/webp'];
const ALL_TYPES: readonly string[] = UPLOAD_MIME_TYPES;

/** Where an uploaded file belongs: a booking or a customer, never both. */
export type UploadTarget =
  | { kind: 'INSPECTION_PHOTO' | 'BOOKING_ATTACHMENT'; bookingId: string }
  | { kind: 'CUSTOMER_DOCUMENT'; customerId: string };

/** The file types a file picker should offer for this kind of upload. */
export function acceptedTypes(kind: UploadKind): readonly string[] {
  return kind === 'INSPECTION_PHOTO' ? IMAGE_TYPES : ALL_TYPES;
}

/** Why a file cannot be uploaded, or undefined when it can. */
export function fileProblem(file: File, kind: UploadKind): string | undefined {
  if (!acceptedTypes(kind).includes(file.type)) {
    return kind === 'INSPECTION_PHOTO'
      ? 'A photograph must be a JPEG, PNG, or WebP picture.'
      : 'Upload a JPEG, PNG, or WebP picture, or a PDF.';
  }
  if (file.size === 0) return 'The file is empty.';
  if (file.size > MAX_UPLOAD_BYTES) return 'The file is larger than 10 MB.';
  if (/[\\/]/.test(file.name)) return 'The file name cannot contain slashes.';
  return undefined;
}

/** A failed upload, with a message written for the person uploading. */
export class UploadError extends Error {}

/** A file size in words, such as "1.4 MB". */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Uploads one file: reserves it with the API, sends the bytes straight to
 * storage, then tells the API the file has arrived. Rejects with an
 * `UploadError` whose message can be shown as it is.
 */
export function useUpload(target: UploadTarget) {
  const { kind } = target;
  const ownerId = target.kind === 'CUSTOMER_DOCUMENT' ? target.customerId : target.bookingId;

  return useCallback(
    async (file: File): Promise<DocumentInfo> => {
      const problem = fileProblem(file, kind);
      if (problem) throw new UploadError(problem);

      let ticket;
      try {
        ticket = await api.documents.requestUpload({
          kind,
          ...(kind === 'CUSTOMER_DOCUMENT' ? { customerId: ownerId } : { bookingId: ownerId }),
          fileName: file.name.slice(0, 200),
          mimeType: file.type as (typeof UPLOAD_MIME_TYPES)[number],
          sizeBytes: file.size,
        });
      } catch (error) {
        throw new UploadError(errorMessage(error, 'The upload could not be started.'));
      }

      try {
        // The storage link takes exactly this request: no cookies and no other headers.
        const response = await fetch(ticket.upload.url, {
          method: ticket.upload.method,
          headers: ticket.upload.headers,
          body: file,
          credentials: 'omit',
        });
        if (!response.ok) throw new Error(`Storage answered ${response.status}`);
        return await api.documents.complete(ticket.document.id);
      } catch (error) {
        // Do not leave a reserved file behind when its bytes never arrived.
        void api.documents.remove(ticket.document.id).catch(() => undefined);
        throw new UploadError(
          errorMessage(error, 'The file could not be sent to storage. Check the connection.'),
        );
      }
    },
    [kind, ownerId],
  );
}
