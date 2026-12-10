'use client';

import {
  STORE_IMAGE_MAX_BYTES,
  STORE_IMAGE_MIME_TYPES,
  type StoreImageInfo,
  type StoreImageMimeType,
} from '@rentflow/types';
import { useCallback } from 'react';
import { UploadError } from '@/components/documents/use-upload';
import { api, API_URL } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

const TYPES: readonly string[] = STORE_IMAGE_MIME_TYPES;
const MAX_MEGABYTES = Math.round(STORE_IMAGE_MAX_BYTES / (1024 * 1024));

/** What a file picker for public pictures should offer. */
export const STORE_IMAGE_ACCEPT = STORE_IMAGE_MIME_TYPES.join(',');

/** The rule for public pictures, in words. */
export const STORE_IMAGE_RULE = `PNG, JPEG, or WebP, up to ${MAX_MEGABYTES} MB.`;

/** Where a public picture belongs: the site itself, or one product. */
export type StoreImageTarget = { kind: 'LOGO' | 'BANNER' } | { kind: 'PRODUCT'; productId: string };

/** The address a picture is shown from. The API redirects it to a short-lived storage link. */
export function storeImageUrl(image: Pick<StoreImageInfo, 'path'>): string {
  return `${API_URL}${image.path}`;
}

/** Why a file cannot be used as a public picture, or undefined when it can. */
export function imageProblem(file: File): string | undefined {
  if (!TYPES.includes(file.type)) return 'A picture must be a PNG, JPEG, or WebP file.';
  if (file.size === 0) return 'The file is empty.';
  if (file.size > STORE_IMAGE_MAX_BYTES) return `The picture is larger than ${MAX_MEGABYTES} MB.`;
  if (/[\\/]/.test(file.name)) return 'The file name cannot contain slashes.';
  return undefined;
}

/**
 * Uploads one public picture the way documents are uploaded: reserves it with
 * the API, sends the bytes straight to storage, then tells the API it has
 * arrived. Rejects with an `UploadError` whose message can be shown as it is.
 */
export function useImageUpload(target: StoreImageTarget) {
  const { kind } = target;
  const productId = target.kind === 'PRODUCT' ? target.productId : null;

  return useCallback(
    async (file: File): Promise<StoreImageInfo> => {
      const problem = imageProblem(file);
      if (problem) throw new UploadError(problem);

      let ticket;
      try {
        ticket = await api.storefront.images.requestUpload({
          kind,
          productId,
          fileName: file.name.slice(0, 200),
          mimeType: file.type as StoreImageMimeType,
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
        return await api.storefront.images.complete(ticket.image.id);
      } catch (error) {
        // Do not leave a reserved picture behind when its bytes never arrived.
        void api.storefront.images.remove(ticket.image.id).catch(() => undefined);
        throw new UploadError(
          errorMessage(error, 'The picture could not be sent to storage. Check the connection.'),
        );
      }
    },
    [kind, productId],
  );
}
