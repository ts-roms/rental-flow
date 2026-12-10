import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Inventory } from './inventory';

export const metadata: Metadata = { title: 'Inventory' };

export default function InventoryPage() {
  return (
    // The tab, page, search, and filters live in the query string.
    <Suspense>
      <Inventory />
    </Suspense>
  );
}
