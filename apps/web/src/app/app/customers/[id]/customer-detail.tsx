'use client';

import type { CustomerInfo } from '@rentflow/types';
import { Button, Card, CardContent, CardHeader, CardTitle, Dialog } from '@rentflow/ui';
import Link from 'next/link';
import { useState } from 'react';
import { CustomerForm } from '@/components/bookings/customer-form';
import { CustomerStatusBadge } from '@/components/bookings/labels';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { Detail, DetailList } from '@/components/detail-list';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { useAuth, useTimezone } from '@/lib/auth';
import { formatDate } from '@/lib/format';
import { useCustomer } from '@/lib/queries';
import { CustomerDocuments } from './customer-documents';

const PARENTS = [{ href: '/app/customers', label: 'Customers' }];

function CustomerView({ customer }: { customer: CustomerInfo }) {
  const { can } = useAuth();
  const timezone = useTimezone();
  const canManage = can('customers.manage');
  const [editing, setEditing] = useState(false);
  const contact = [customer.firstName, customer.lastName].filter(Boolean).join(' ');

  return (
    <>
      <PageHeader
        parents={PARENTS}
        title={customer.displayName}
        description={`${customer.type === 'COMPANY' ? 'Company' : 'Person'} · customer since ${formatDate(customer.createdAt, timezone)}`}
        badge={<CustomerStatusBadge status={customer.status} />}
        actions={
          <div className="flex flex-wrap gap-2">
            {can('bookings.read') && (
              <Button asChild variant="outline">
                <Link href={`/app/bookings?customerId=${customer.id}`}>Bookings</Link>
              </Button>
            )}
            {canManage && (
              <Button variant="outline" onClick={() => setEditing(true)}>
                Edit
              </Button>
            )}
          </div>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle>Details</CardTitle>
        </CardHeader>
        <CardContent>
          <DetailList>
            {customer.type === 'COMPANY' && (
              <Detail label="Contact person">{contact || '—'}</Detail>
            )}
            <Detail label="Email">{customer.email ?? '—'}</Detail>
            <Detail label="Phone">{customer.phone || '—'}</Detail>
            <Detail label="Group">{customer.groupTag ?? '—'}</Detail>
            <Detail label="Notes">
              {customer.notes ? (
                <span className="whitespace-pre-wrap font-normal">{customer.notes}</span>
              ) : (
                '—'
              )}
            </Detail>
          </DetailList>
        </CardContent>
      </Card>

      <CustomerDocuments customerId={customer.id} canManage={canManage} />

      <Dialog
        open={editing}
        onClose={() => setEditing(false)}
        size="lg"
        title={`Edit ${customer.displayName}`}
      >
        {editing && (
          <CustomerForm
            customer={customer}
            onSaved={() => setEditing(false)}
            onCancel={() => setEditing(false)}
          />
        )}
      </Dialog>
    </>
  );
}

function CustomerLoader({ id }: { id: string }) {
  const customer = useCustomer(id);
  // Data from an earlier load stays on screen if a background refresh fails.
  if (customer.data) return <CustomerView customer={customer.data} />;
  return (
    <>
      <PageHeader parents={PARENTS} title="Customer" />
      <Card>
        {customer.isPending ? (
          <RowsSkeleton label="Loading the customer" rows={6} />
        ) : (
          <ErrorState
            subject="this customer"
            error={customer.error}
            onRetry={() => void customer.refetch()}
            retrying={customer.isFetching}
          />
        )}
      </Card>
    </>
  );
}

export function CustomerDetailPage({ id }: { id: string }) {
  return (
    <RequirePermission permission="customers.read">
      <CustomerLoader id={id} />
    </RequirePermission>
  );
}
