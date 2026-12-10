'use client';

import type { CustomerInfo } from '@rentflow/types';
import { Alert, Button, Dialog, Field, Input, Spinner } from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { errorMessage } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';
import { useDebounced } from '@/lib/use-debounced';
import { CustomerForm } from './customer-form';
import { CustomerStatusBadge } from './labels';

const RESULTS = 8;

function contactLine(customer: CustomerInfo): string {
  return [customer.email, customer.phone].filter(Boolean).join(' · ') || 'No contact details';
}

interface CustomerPickerProps {
  value: CustomerInfo | null;
  onChange: (customer: CustomerInfo | null) => void;
  error?: string;
}

/** Finds an active customer by name, email, or phone, or adds a new one. */
export function CustomerPicker({ value, onChange, error }: CustomerPickerProps) {
  const { can } = useAuth();
  const canRead = can('customers.read');
  const canAdd = can('customers.manage');
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState(false);
  const settled = useDebounced(search.trim(), 300);
  const query = { q: settled || undefined, status: 'ACTIVE' as const, pageSize: RESULTS };
  const results = useQuery({
    queryKey: queryKeys.customers.list(query),
    queryFn: ({ signal }) => api.customers.list(query, { signal }),
    enabled: canRead && value === null,
  });

  const addButton = canAdd && (
    <Button variant="outline" onClick={() => setAdding(true)}>
      <Plus aria-hidden="true" />
      Add customer
    </Button>
  );
  const dialog = (
    <Dialog open={adding} onClose={() => setAdding(false)} size="lg" title="Add customer">
      {adding && (
        <CustomerForm
          onCancel={() => setAdding(false)}
          onSaved={(customer) => {
            setAdding(false);
            // Only an active customer can be booked for.
            if (customer.status === 'ACTIVE') onChange(customer);
          }}
        />
      )}
    </Dialog>
  );

  if (value) {
    return (
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-md border border-border p-3">
          <div className="flex min-w-0 flex-col gap-0.5 text-sm">
            <span className="flex flex-wrap items-center gap-2 font-medium">
              {value.displayName}
              {value.status !== 'ACTIVE' && <CustomerStatusBadge status={value.status} />}
            </span>
            <span className="break-all text-muted-foreground">{contactLine(value)}</span>
            {value.groupTag && (
              <span className="text-xs text-muted-foreground">
                Customer group: {value.groupTag}
              </span>
            )}
          </div>
          <Button variant="outline" size="sm" onClick={() => onChange(null)}>
            Change customer
          </Button>
        </div>
        {error && (
          <p role="alert" className="text-xs font-medium text-destructive">
            {error}
          </p>
        )}
      </div>
    );
  }

  if (!canRead) {
    return (
      <div className="flex flex-col gap-3">
        <Alert variant="info" title="Your role cannot see customers">
          {canAdd
            ? 'You can add a new customer for this booking.'
            : 'Ask an owner or administrator for access to customers to make a booking.'}
        </Alert>
        {error && (
          <p role="alert" className="text-xs font-medium text-destructive">
            {error}
          </p>
        )}
        <div>{addButton}</div>
        {dialog}
      </div>
    );
  }

  const items = results.data?.items ?? [];
  const waiting = results.isPending || settled !== search.trim();

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <Field
          label="Find a customer"
          hint="Search by name, email, or phone. Only active customers are listed."
          error={error}
          className="min-w-0 flex-1 basis-64"
        >
          {(props) => (
            <Input
              type="search"
              autoComplete="off"
              maxLength={80}
              placeholder="Start typing…"
              {...props}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          )}
        </Field>
      </div>
      {results.isError ? (
        <Alert variant="danger" title="We could not load the customers">
          {errorMessage(results.error)}
        </Alert>
      ) : waiting ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner /> Looking for customers…
        </p>
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {settled ? `No active customer matches “${settled}”.` : 'There are no customers yet.'}
        </p>
      ) : (
        <ul
          aria-label="Matching customers"
          className="divide-y divide-border rounded-md border border-border"
        >
          {items.map((customer) => (
            <li key={customer.id}>
              <button
                type="button"
                onClick={() => onChange(customer)}
                className="flex w-full flex-col gap-0.5 px-3 py-2 text-left text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <span className="font-medium">{customer.displayName}</span>
                <span className="break-all text-xs text-muted-foreground">
                  {contactLine(customer)}
                  {customer.groupTag ? ` · ${customer.groupTag}` : ''}
                </span>
              </button>
            </li>
          ))}
          {(results.data?.pagination.total ?? 0) > items.length && (
            <li className="px-3 py-2 text-xs text-muted-foreground">
              Showing the first {items.length}. Type more to narrow the list.
            </li>
          )}
        </ul>
      )}
      <div>{addButton}</div>
      {dialog}
    </div>
  );
}
