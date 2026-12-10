import type { Metadata } from 'next';
import { PageHeader } from '@/components/page-header';
import { BusinessHelp } from './help';

export const metadata: Metadata = { title: 'Help Center' };

export default function HelpPage() {
  return (
    <>
      <PageHeader
        title="Help Center"
        description="How to find your way around RentFlow, and answers to common questions."
      />
      <BusinessHelp />
    </>
  );
}
