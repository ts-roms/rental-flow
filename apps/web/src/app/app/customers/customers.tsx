'use client';

import { CUSTOMER_STATUS_LABELS, type CustomerInfo, type CustomerStatus } from '@rentflow/types';
import {
  Button,
  Card,
  Dialog,
  EmptyState,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@rentflow/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Contact, Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { CustomerForm } from '@/components/bookings/customer-form';
import { CustomerStatusBadge } from '@/components/bookings/labels';
import { ConfirmAction } from '@/components/catalog/confirm-action';
import {
  FilterForm,
  FilterSelect,
  SEARCH_MAX_LENGTH,
  SearchInput,
} from '@/components/list/filter-form';
import { PagedList } from '@/components/list/paged-list';
import { useUrlView } from '@/components/list/use-url-view';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { queryKeys } from '@/lib/query-keys';
import { parseChoice, parsePage } from '@/lib/url-state';

const PAGE_SIZE = 20;
const STATUSES: readonly CustomerStatus[] = ['ACTIVE', 'BLOCKED', 'ARCHIVED'];

type Panel = { mode: 'create' } | { mode: 'edit'; customer: CustomerInfo };

/** The person behind a company, or nothing for a person. */
function contactName(customer: CustomerInfo): string {
  if (customer.type !== 'COMPANY') return '';
  return [customer.firstName, customer.lastName].filter(Boolean).join(' ');
}

function CustomersView({
  canManage,
  onAdd,
  onEdit,
  onDelete,
}: {
  canManage: boolean;
  onAdd: () => void;
  onEdit: (customer: CustomerInfo) => void;
  onDelete: (customer: CustomerInfo) => void;
}) {
  const { can } = useAuth();
  const { params, show } = useUrlView();
  const canSeeBookings = can('bookings.read');

  const view = {
    page: parsePage(params.get('page')),
    q: (params.get('q') ?? '').trim().slice(0, SEARCH_MAX_LENGTH),
    status: parseChoice(params.get('status'), STATUSES),
  };
  const query = {
    page: view.page,
    pageSize: PAGE_SIZE,
    q: view.q || undefined,
    status: view.status,
  };
  const filtered = Boolean(view.q || view.status);

  const customers = useQuery({
    queryKey: queryKeys.customers.list(query),
    queryFn: ({ signal }) => api.customers.list(query, { signal }),
    placeholderData: keepPreviousData,
  });

  return (
    <Card>
      <FilterForm
        resetKey={[view.q, view.status].join('|')}
        filtered={filtered}
        onClear={() => show({})}
        onApply={(read) =>
          show({ page: 1, q: read('q'), status: parseChoice(read('status'), STATUSES) })
        }
      >
        <SearchInput defaultValue={view.q} placeholder="Name, email, or phone" />
        <FilterSelect
          name="status"
          label="Status"
          allLabel="Active and blocked"
          defaultValue={view.status}
          options={STATUSES.map((status) => ({
            value: status,
            label: CUSTOMER_STATUS_LABELS[status],
          }))}
        />
      </FilterForm>

      <PagedList
        query={customers}
        subject="the customers"
        onPageChange={(page) => show({ ...view, page })}
        empty={
          <EmptyState
            icon={<Contact />}
            title={filtered ? 'No customers match these filters' : 'No customers yet'}
            description={
              filtered
                ? 'Try different words or another status, or clear the filters. Archived customers are listed only under Archived.'
                : 'Customers are the people and companies you make bookings for.'
            }
            action={
              view.page > 1 ? (
                <Button variant="outline" onClick={() => show({ ...view, page: 1 })}>
                  Back to the first page
                </Button>
              ) : (
                !filtered &&
                canManage && (
                  <Button onClick={onAdd}>
                    <Plus aria-hidden="true" />
                    Add customer
                  </Button>
                )
              )
            }
          />
        }
      >
        {(items, stale) => (
          <Table aria-busy={stale}>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Phone</TableHead>
                <TableHead>Group</TableHead>
                <TableHead>Status</TableHead>
                {(canSeeBookings || canManage) && (
                  <TableHead className="text-right">Actions</TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody className={stale ? 'opacity-60' : undefined}>
              {items.map((customer) => (
                <TableRow key={customer.id}>
                  <TableCell>
                    <TextLink href={`/app/customers/${customer.id}`}>
                      {customer.displayName}
                    </TextLink>
                    {contactName(customer) && (
                      <span className="block text-xs text-muted-foreground">
                        Contact: {contactName(customer)}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="break-all">{customer.email ?? '—'}</TableCell>
                  <TableCell className="whitespace-nowrap">{customer.phone || '—'}</TableCell>
                  <TableCell>{customer.groupTag ?? '—'}</TableCell>
                  <TableCell>
                    <CustomerStatusBadge status={customer.status} />
                  </TableCell>
                  {(canSeeBookings || canManage) && (
                    <TableCell>
                      <span className="flex justify-end gap-2">
                        {canSeeBookings && (
                          <Button asChild variant="outline" size="sm">
                            <Link
                              href={`/app/bookings?customerId=${customer.id}`}
                              aria-label={`Bookings of ${customer.displayName}`}
                            >
                              Bookings
                            </Link>
                          </Button>
                        )}
                        {canManage && (
                          <>
                            <Button
                              variant="outline"
                              size="sm"
                              aria-label={`Edit ${customer.displayName}`}
                              onClick={() => onEdit(customer)}
                            >
                              Edit
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              className="text-destructive"
                              aria-label={`Delete ${customer.displayName}`}
                              onClick={() => onDelete(customer)}
                            >
                              Delete
                            </Button>
                          </>
                        )}
                      </span>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </PagedList>
    </Card>
  );
}

export function Customers() {
  const { can } = useAuth();
  const canManage = can('customers.manage');
  const [panel, setPanel] = useState<Panel | null>(null);
  const [deleting, setDeleting] = useState<CustomerInfo | null>(null);

  return (
    <>
      <PageHeader
        title="Customers"
        description="The people and companies you rent to."
        actions={
          can('customers.read') &&
          canManage && (
            <Button onClick={() => setPanel({ mode: 'create' })}>
              <Plus aria-hidden="true" />
              Add customer
            </Button>
          )
        }
      />
      <RequirePermission permission="customers.read">
        <CustomersView
          canManage={canManage}
          onAdd={() => setPanel({ mode: 'create' })}
          onEdit={(customer) => setPanel({ mode: 'edit', customer })}
          onDelete={setDeleting}
        />
        <Dialog
          open={panel !== null}
          onClose={() => setPanel(null)}
          size="lg"
          title={panel?.mode === 'edit' ? `Edit ${panel.customer.displayName}` : 'Add customer'}
        >
          {panel && (
            <CustomerForm
              customer={panel.mode === 'edit' ? panel.customer : undefined}
              onSaved={() => setPanel(null)}
              onCancel={() => setPanel(null)}
            />
          )}
        </Dialog>
        <ConfirmAction
          target={deleting}
          onClose={() => setDeleting(null)}
          title="Delete this customer?"
          description={(customer) =>
            `${customer.displayName} will be removed for good. A customer who has bookings cannot be deleted; archive them instead.`
          }
          confirmLabel="Delete customer"
          action={(customer) => api.customers.remove(customer.id)}
          success={(customer) => ({ title: 'Customer deleted', description: customer.displayName })}
          invalidate={queryKeys.customers.all}
        />
      </RequirePermission>
    </>
  );
}
