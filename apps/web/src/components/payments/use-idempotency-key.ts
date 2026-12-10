'use client';

import { newIdempotencyKey } from '@rentflow/sdk';
import { useCallback, useRef } from 'react';

/**
 * The key that lets the server recognise a repeated money-moving request.
 * Sending the same values again (a retry after a dropped connection, a
 * double click) reuses the key, so the money moves once. Changed values are a
 * new request and get a new key. The form is unmounted after a success, so
 * the next one starts with a fresh key.
 */
export function useIdempotencyKey(): (body: unknown) => string {
  const held = useRef<{ key: string; fingerprint: string } | null>(null);
  return useCallback((body: unknown) => {
    const fingerprint = JSON.stringify(body);
    if (held.current?.fingerprint !== fingerprint) {
      held.current = { key: newIdempotencyKey(), fingerprint };
    }
    return held.current.key;
  }, []);
}
