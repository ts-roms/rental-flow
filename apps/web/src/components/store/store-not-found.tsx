import { Card, EmptyState } from '@rentflow/ui';
import { Store } from 'lucide-react';

/** Shown when there is no public site at an address: unknown, switched off, or not active. */
export function StoreNotFound() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col justify-center px-4 py-10">
      <Card className="rounded-2xl shadow-raised">
        <EmptyState
          icon={<Store />}
          title="There is no site at this address"
          description="The business may have changed its address or taken its site offline. Check the link, or ask the business for the right one."
        />
      </Card>
    </main>
  );
}
