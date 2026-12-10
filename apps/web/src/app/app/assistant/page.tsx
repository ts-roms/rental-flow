import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Assistant } from '@/components/assistant/assistant';

export const metadata: Metadata = { title: 'Assistant' };

export default function AssistantPage() {
  return (
    // The open tab, conversation, and suggestion filter are kept in the query string.
    <Suspense>
      <Assistant />
    </Suspense>
  );
}
