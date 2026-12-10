import type { Metadata } from 'next';
import { AgreementWording } from './agreement-wording';

export const metadata: Metadata = { title: 'Agreement wording' };

export default function AgreementWordingPage() {
  return <AgreementWording />;
}
