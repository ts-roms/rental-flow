import type { Metadata } from 'next';
import { RentalRules } from './rental-rules';

export const metadata: Metadata = { title: 'Rental rules' };

export default function RentalRulesPage() {
  return <RentalRules />;
}
