'use client';

import { Card, CardContent } from '@rentflow/ui';
import { useSearchParams } from 'next/navigation';
import { AssetForm } from '@/components/inventory/asset-form';
import { parseId } from '@/lib/url-state';

export function NewAsset() {
  const productId = parseId(useSearchParams().get('product'));
  return (
    <Card>
      <CardContent className="pt-5">
        <AssetForm productId={productId} />
      </CardContent>
    </Card>
  );
}
