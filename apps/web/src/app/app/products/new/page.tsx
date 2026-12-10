import type { Metadata } from 'next';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { NewProduct } from './new-product';

export const metadata: Metadata = { title: 'New product' };

export default function NewProductPage() {
  return (
    <>
      <PageHeader
        parents={[{ href: '/app/products', label: 'Products' }]}
        title="New product"
        description="A product starts as a draft. Publish it when it is ready to be rented."
      />
      <RequirePermission permission="catalog.manage">
        <NewProduct />
      </RequirePermission>
    </>
  );
}
