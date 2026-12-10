import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Pricing } from './pricing';

export const metadata: Metadata = { title: 'Pricing' };

export default function PricingPage() {
  return (
    // The tab and the product to quote live in the query string.
    <Suspense>
      <Pricing />
    </Suspense>
  );
}
