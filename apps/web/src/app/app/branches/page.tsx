import type { Metadata } from 'next';
import { Branches } from './branches';

export const metadata: Metadata = { title: 'Branches' };

export default function BranchesPage() {
  return <Branches />;
}
