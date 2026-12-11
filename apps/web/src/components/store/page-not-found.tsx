'use client';

import { Button, Card, EmptyState } from '@rentflow/ui';
import { SearchX } from 'lucide-react';
import Link from 'next/link';
import { useStoreLinks } from './store-context';

/** A page of the store that does not exist, such as a product that was taken down. */
export function PageNotFound({
  title = 'This page could not be found',
  description = 'It may have been moved or taken down.',
}: {
  title?: string;
  description?: string;
}) {
  const { href } = useStoreLinks();
  return (
    <Card className="rounded-2xl">
      <EmptyState
        icon={<SearchX />}
        title={title}
        description={description}
        action={
          <Button asChild>
            <Link href={href('/products')}>See all products</Link>
          </Button>
        }
      />
    </Card>
  );
}
