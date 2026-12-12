'use client';

import type { ReactNode } from 'react';
import { useOnPremises } from '@/lib/deployment';

/**
 * Content that belongs to the hosted service only: sign-up and plans. A
 * self-hosted installation serves one business and has neither, so it is left
 * out there. Until the mode is known the hosted page is shown.
 */
export function CloudOnly({ children }: { children: ReactNode }) {
  return useOnPremises() ? null : children;
}
