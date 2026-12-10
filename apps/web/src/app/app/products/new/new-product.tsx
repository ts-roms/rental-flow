'use client';

import { Card, CardContent } from '@rentflow/ui';
import { ProductForm } from '../product-form';

export function NewProduct() {
  return (
    <Card>
      <CardContent className="pt-5">
        <ProductForm />
      </CardContent>
    </Card>
  );
}
