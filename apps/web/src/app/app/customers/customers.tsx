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
  cn,
} from '@rentflow/ui';
import { keepPreviousData, useQueries, useQuery } from '@tanstack/react-query';
import { BookOpenCheck, Building2, Contact, Mail, Pencil, Phone, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type MouseEvent } from 'react';
import { initialsOf } from '@/components/avatar';
import { CustomerForm } from '@/components/bookings/customer-form';
import { CustomerStatusBadge } from '@/components/bookings/labels';
import { ConfirmAction } from '@/components/catalog/confirm-action';
import { FilterForm, SEARCH_MAX_LENGTH, SearchInput } from '@/components/list/filter-form';
import { PagedList } from '@/components/list/paged-list';
import { useUrlView } from '@/components/list/use-url-view';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDate } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';
import { parseChoice, parsePage } from '@/lib/url-state';

const PAGE_SIZE = 20;
const STATUSES: readonly CustomerStatus[] = ['ACTIVE', 'BLOCKED', 'ARCHIVED'];

/** The status tabs. Without a status the list shows active and blocked customers. */
const STATUS_TABS: readonly { value: CustomerStatus | undefined; label: string }[] = [
  { value: undefined, label: 'Active and blocked' },
  ...STATUSES.map((status) => ({ value: status, label: CUSTOMER_STATUS_LABELS[status] })),
];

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
  const router = useRouter();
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
  // Each tab's count under the same search.
  const counts = useQueries({
    queries: STATUS_TABS.map((tab) => {
      const countQuery = { ...query, page: 1, pageSize: 1, status: tab.value };
      return {
        queryKey: queryKeys.customers.list(countQuery),
        queryFn: ({ signal }: { signal: AbortSignal }) =>
          api.customers.list(countQuery, { signal }),
        placeholderData: keepPreviousData,
      };
    }),
  });

  // A click anywhere on a row opens the customer; links and buttons inside it keep their own.
  function openRow(event: MouseEvent<HTMLTableRowElement>, id: string) {
    if ((event.target as HTMLElement).closest('a, button')) return;
    if (window.getSelection()?.toString()) return;
    router.push(`/app/customers/${id}`);
  }

  return (
    <Card>
      <div className="px-5 pt-5">
        <div
          role="group"
          aria-label="Show customers by status"
          className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl bg-muted p-1"
        >
          {STATUS_TABS.map((tab, index) => {
            const selected = view.status === tab.value;
            const total = counts[index]?.data?.pagination.total;
            return (
              <button
                key={tab.value ?? 'current'}
                type="button"
                aria-pressed={selected}
                onClick={() => show({ ...view, page: 1, status: tab.value })}
                className={cn(
                  'inline-flex items-center gap-2 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  selected
                    ? 'bg-card text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {tab.label}
                {total !== undefined && (
                  <span
                    className={cn(
                      'rounded-full px-1.5 py-px text-xs tabular-nums',
                      selected ? 'bg-primary/10 text-primary' : 'bg-background/70',
                    )}
                  >
                    {total.toLocaleString()}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
      <FilterForm
        resetKey={[view.q, view.status].join('|')}
        filtered={filtered}
        onClear={() => show({})}
        onApply={(read) => show({ page: 1, q: read('q'), status: view.status })}
      >
        <SearchInput defaultValue={view.q} placeholder="Name, email, or phone" />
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
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead>Customer</TableHead>
                <TableHead>Contact</TableHead>
                <TableHead>Group</TableHead>
                <TableHead>Status</TableHead>
                {(canSeeBookings || canManage) && (
                  <TableHead className="text-right">Actions</TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody className={stale ? 'opacity-60' : undefined}>
              {items.map((customer) => {
                const company = customer.type === 'COMPANY';
                return (
                  <TableRow
                    key={customer.id}
                    onClick={(event) => openRow(event, customer.id)}
                    className="cursor-pointer"
                  >
                    <TableCell>
                      <span className="flex items-center gap-3">
                        <span
                          aria-hidden="true"
                          className={cn(
                            'inline-flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
                            company ? 'bg-accent/10 text-accent' : 'bg-primary/10 text-primary',
                          )}
                        >
                          {company ? (
                            <Building2 className="size-4" />
                          ) : (
                            initialsOf(customer.displayName)
                          )}
                        </span>
                        <span className="flex min-w-0 flex-col">
                          <TextLink
                            href={`/app/customers/${customer.id}`}
                            className="whitespace-nowrap font-medium"
                          >
                            {customer.displayName}
                          </TextLink>
                          <span className="text-xs text-muted-foreground">
                            {contactName(customer)
                              ? `Contact: ${contactName(customer)}`
                              : `${company ? 'Company' : 'Person'} · since ${formatDate(customer.createdAt, undefined)}`}
                          </span>
                        </span>
                      </span>
                    </TableCell>
                    <TableCell>
                      <span className="flex flex-col gap-1 text-sm">
                        <span className="inline-flex items-center gap-1.5">
                          <Mail
                            aria-hidden="true"
                            className="size-3.5 shrink-0 text-muted-foreground"
                          />
                          <span className="break-all">{customer.email ?? '—'}</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                          <Phone
                            aria-hidden="true"
                            className="size-3.5 shrink-0 text-muted-foreground"
                          />
                          {customer.phone || '—'}
                        </span>
                      </span>
                    </TableCell>
                    <TableCell>
                      {customer.groupTag ? (
                        <span className="rounded-md border border-border bg-muted/50 px-2 py-0.5 text-xs font-medium">
                          {customer.groupTag}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <CustomerStatusBadge status={customer.status} />
                    </TableCell>
                    {(canSeeBookings || canManage) && (
                      <TableCell>
                        <span className="flex justify-end gap-1">
                          {canSeeBookings && (
                            <Button asChild variant="ghost" size="sm">
                              <Link
                                href={`/app/bookings?customerId=${customer.id}`}
                                aria-label={`Bookings of ${customer.displayName}`}
                              >
                                <BookOpenCheck aria-hidden="true" />
                                Bookings
                              </Link>
                            </Button>
                          )}
                          {canManage && (
                            <>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="size-8 p-0"
                                title="Edit"
                                aria-label={`Edit ${customer.displayName}`}
                                onClick={() => onEdit(customer)}
                              >
                                <Pencil aria-hidden="true" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="size-8 p-0 text-muted-foreground hover:text-destructive"
                                title="Delete"
                                aria-label={`Delete ${customer.displayName}`}
                                onClick={() => onDelete(customer)}
                              >
                                <Trash2 aria-hidden="true" />
                              </Button>
                            </>
                          )}
                        </span>
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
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
