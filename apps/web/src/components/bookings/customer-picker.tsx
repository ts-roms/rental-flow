'use client';

import type { CustomerInfo } from '@rentflow/types';
import { Alert, Button, Dialog, Spinner, cn } from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { Mail, Phone, Plus, Search, UserRound, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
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

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return (
    (parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : '')
  ).toUpperCase();
}

/** A new customer's details from what was searched for: an email, a phone number, or a name. */
function prefillFrom(
  search: string,
): Partial<Pick<CustomerInfo, 'firstName' | 'lastName' | 'email' | 'phone'>> {
  const text = search.trim();
  if (!text) return {};
  if (text.includes('@')) return { email: text };
  if (/^[+\d][\d\s()-]{5,}$/.test(text)) return { phone: text };
  const [firstName, ...rest] = text.split(/\s+/);
  return { firstName, lastName: rest.join(' ') };
}

function Initials({ name }: { name: string }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary"
    >
      {initials(name) || <UserRound className="size-4" />}
    </span>
  );
}

interface CustomerPickerProps {
  value: CustomerInfo | null;
  onChange: (customer: CustomerInfo | null) => void;
  error?: string;
}

/**
 * Finds an active customer by name, email, or phone, or adds a new one. Nobody
 * is listed until something is typed; adding a customer is the last choice in
 * the list.
 */
export function CustomerPicker({ value, onChange, error }: CustomerPickerProps) {
  const { can } = useAuth();
  const canRead = can('customers.read');
  const canAdd = can('customers.manage');
  const inputId = useId();
  const listId = useId();
  const hintId = useId();
  const errorId = useId();
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [adding, setAdding] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const changeRef = useRef<HTMLButtonElement>(null);
  const settled = useDebounced(search.trim(), 300);
  const query = { q: settled || undefined, status: 'ACTIVE' as const, pageSize: RESULTS };
  const results = useQuery({
    queryKey: queryKeys.customers.list(query),
    queryFn: ({ signal }) => api.customers.list(query, { signal }),
    // Customers are listed only for a search.
    enabled: canRead && value === null && settled.length > 0,
  });

  // A click anywhere else closes the list.
  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (!boxRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const typed = search.trim();
  const waiting = typed.length > 0 && (settled !== typed || results.isPending);
  const items = typed && !waiting ? (results.data?.items ?? []) : [];
  // The choices the arrow keys move through: each customer, then adding one.
  const choices: Array<{ kind: 'customer'; customer: CustomerInfo } | { kind: 'add' }> = [
    ...items.map((customer) => ({ kind: 'customer' as const, customer })),
    ...(canAdd ? [{ kind: 'add' as const }] : []),
  ];
  const showList = open && (typed.length > 0 || canAdd);
  const current = Math.min(active, Math.max(choices.length - 1, 0));

  function choose(index: number) {
    const choice = choices[index];
    if (!choice) return;
    setOpen(false);
    if (choice.kind === 'add') {
      setAdding(typed);
      return;
    }
    setSearch('');
    onChange(choice.customer);
    // The "Change" button takes the place of the search box.
    requestAnimationFrame(() => changeRef.current?.focus());
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((current + step + choices.length) % Math.max(choices.length, 1));
    } else if (event.key === 'Enter') {
      if (showList && choices.length > 0) {
        event.preventDefault();
        choose(current);
      }
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      setOpen(false);
    }
  }

  const dialog = (
    <Dialog open={adding !== null} onClose={() => setAdding(null)} size="lg" title="Add customer">
      {adding !== null && (
        <CustomerForm
          prefill={prefillFrom(adding)}
          onCancel={() => setAdding(null)}
          onSaved={(customer) => {
            setAdding(null);
            setSearch('');
            // Only an active customer can be booked for.
            if (customer.status === 'ACTIVE') onChange(customer);
          }}
        />
      )}
    </Dialog>
  );

  const errorLine = error && (
    <p id={errorId} role="alert" className="text-xs font-medium text-destructive">
      {error}
    </p>
  );

  if (value) {
    return (
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 p-3">
          <Initials name={value.displayName} />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm">
            <span className="flex flex-wrap items-center gap-2 font-semibold">
              {value.displayName}
              {value.status !== 'ACTIVE' && <CustomerStatusBadge status={value.status} />}
            </span>
            <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
              {value.email && (
                <span className="inline-flex items-center gap-1 break-all">
                  <Mail aria-hidden="true" className="size-3" />
                  {value.email}
                </span>
              )}
              {value.phone && (
                <span className="inline-flex items-center gap-1">
                  <Phone aria-hidden="true" className="size-3" />
                  {value.phone}
                </span>
              )}
              {!value.email && !value.phone && 'No contact details'}
              {value.groupTag && <span>Customer group: {value.groupTag}</span>}
            </span>
          </div>
          <Button
            ref={changeRef}
            variant="outline"
            size="sm"
            onClick={() => {
              onChange(null);
              requestAnimationFrame(() => inputRef.current?.focus());
            }}
          >
            Change customer
          </Button>
        </div>
        {errorLine}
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
        {errorLine}
        {canAdd && (
          <div>
            <Button variant="outline" onClick={() => setAdding('')}>
              <Plus aria-hidden="true" />
              Add customer
            </Button>
          </div>
        )}
        {dialog}
      </div>
    );
  }

  const optionId = (index: number) => `${listId}-${index}`;
  const total = results.data?.pagination.total ?? 0;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="text-sm font-medium">
        Find a customer
      </label>
      <div ref={boxRef} className="relative">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <input
          ref={inputRef}
          id={inputId}
          type="search"
          role="combobox"
          autoComplete="off"
          maxLength={80}
          placeholder="Search by name, email, or phone"
          aria-autocomplete="list"
          aria-expanded={showList}
          aria-controls={showList ? listId : undefined}
          aria-activedescendant={showList && choices.length > 0 ? optionId(current) : undefined}
          aria-describedby={error ? `${hintId} ${errorId}` : hintId}
          aria-invalid={error ? true : undefined}
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          className="h-11 w-full rounded-xl border border-foreground/15 bg-muted/40 pl-9 pr-9 text-sm outline-none transition-[border-color,box-shadow,background-color] placeholder:text-muted-foreground hover:border-foreground/30 focus-visible:border-primary/60 focus-visible:bg-card focus-visible:ring-4 focus-visible:ring-ring/15 aria-invalid:border-destructive [&::-webkit-search-cancel-button]:hidden"
        />
        {search && (
          <button
            type="button"
            aria-label="Clear the search"
            onClick={() => {
              setSearch('');
              inputRef.current?.focus();
            }}
            className="absolute right-2 top-1/2 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        )}

        {showList && (
          <div className="absolute inset-x-0 top-full z-30 mt-1.5 overflow-hidden rounded-xl border border-border bg-card shadow-xl">
            {typed && results.isError ? (
              <div className="p-3">
                <Alert variant="danger" title="We could not load the customers">
                  {errorMessage(results.error)}
                </Alert>
              </div>
            ) : typed && waiting ? (
              <p
                role="status"
                className="flex items-center gap-2 px-3 py-3 text-sm text-muted-foreground"
              >
                <Spinner /> Looking for customers…
              </p>
            ) : typed && items.length === 0 ? (
              <p className="px-3 py-3 text-sm text-muted-foreground">
                No active customer matches “{typed}”.
              </p>
            ) : !typed ? (
              <p className="px-3 py-2.5 text-xs text-muted-foreground">Type to find a customer.</p>
            ) : null}
            <ul
              id={listId}
              role="listbox"
              aria-label="Matching customers"
              className="max-h-80 overflow-y-auto"
            >
              {choices.map((choice, index) =>
                choice.kind === 'customer' ? (
                  <li
                    key={choice.customer.id}
                    id={optionId(index)}
                    role="option"
                    aria-selected={index === current}
                    onPointerDown={(event) => event.preventDefault()}
                    onClick={() => choose(index)}
                    onPointerMove={() => setActive(index)}
                    className={cn(
                      'flex cursor-pointer items-center gap-3 px-3 py-2 text-sm',
                      index === current && 'bg-muted',
                    )}
                  >
                    <Initials name={choice.customer.displayName} />
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate font-medium">{choice.customer.displayName}</span>
                      <span className="truncate text-xs text-muted-foreground">
                        {contactLine(choice.customer)}
                        {choice.customer.groupTag ? ` · ${choice.customer.groupTag}` : ''}
                      </span>
                    </span>
                  </li>
                ) : (
                  <li
                    key="add"
                    id={optionId(index)}
                    role="option"
                    aria-selected={index === current}
                    onPointerDown={(event) => event.preventDefault()}
                    onClick={() => choose(index)}
                    onPointerMove={() => setActive(index)}
                    className={cn(
                      'flex cursor-pointer items-center gap-3 border-t border-border px-3 py-2.5 text-sm font-medium text-primary',
                      index === current && 'bg-primary/5',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className="inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-dashed border-primary/50"
                    >
                      <Plus className="size-4" />
                    </span>
                    {typed ? `Add customer “${typed}”` : 'Add customer'}
                  </li>
                ),
              )}
            </ul>
            {typed && total > items.length && items.length > 0 && (
              <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">
                Showing the first {items.length} of {total.toLocaleString()}. Type more to narrow
                the list.
              </p>
            )}
          </div>
        )}
      </div>
      <p id={hintId} className="text-xs text-muted-foreground">
        Only active customers are listed.
        {canAdd && ' Not there yet? Add them from the list.'}
      </p>
      {errorLine}
      {dialog}
    </div>
  );
}
