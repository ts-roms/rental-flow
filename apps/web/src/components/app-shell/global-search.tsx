'use client';

import type { PermissionKey } from '@rentflow/types';
import { cn, Spinner } from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  BookOpenCheck,
  Contact,
  ScanBarcode,
  Search,
  type LucideIcon,
} from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { queryKeys } from '@/lib/query-keys';
import { useDebounced } from '@/lib/use-debounced';

/** Fewer than this many characters match too much to be worth asking. */
const MIN_LENGTH = 2;
const PER_GROUP = 4;
const MAX_LENGTH = 80;

type GroupKey = 'bookings' | 'customers' | 'assets';

interface Option {
  key: string;
  href: string;
  title: string;
  subtitle?: string;
  icon: LucideIcon;
  /** "See all" rows lead to the full list rather than one record. */
  seeAll?: boolean;
}

interface Group {
  key: GroupKey;
  label: string;
  options: Option[];
}

const GROUPS: Record<GroupKey, { label: string; permission: PermissionKey; list: string }> = {
  bookings: { label: 'Bookings', permission: 'bookings.read', list: '/app/bookings' },
  customers: { label: 'Customers', permission: 'customers.read', list: '/app/customers' },
  assets: { label: 'Assets', permission: 'inventory.read', list: '/app/assets' },
};

function useIsMac(): boolean {
  // The shell renders only in the browser, after the session has loaded.
  const [mac] = useState(
    () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform),
  );
  return mac;
}

/** True when the people this session can see include at least one searchable list. */
export function canSearch(can: (permission: PermissionKey) => boolean): boolean {
  return Object.values(GROUPS).some((group) => can(group.permission));
}

/**
 * Finds bookings, customers, and assets from anywhere in the app. A combobox:
 * arrow keys move through the results, Enter opens one, Escape closes the list.
 * Ctrl+K (⌘K on a Mac) focuses it.
 */
export function GlobalSearch({ className }: { className?: string }) {
  const { can } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const isMac = useIsMac();
  const listId = useId();
  const optionPrefix = useId();
  const container = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  // Remembering the page the list was opened on closes it on any navigation.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const [active, setActive] = useState(-1);

  const typed = text.trim();
  const term = useDebounced(typed, 250);
  const ready = term.length >= MIN_LENGTH;
  const open = openOn === pathname && typed.length >= MIN_LENGTH;
  const query = { page: 1, pageSize: PER_GROUP, q: term };

  const bookings = useQuery({
    queryKey: queryKeys.bookings.list(query),
    queryFn: ({ signal }) => api.bookings.list(query, { signal }),
    enabled: ready && can('bookings.read'),
  });
  const customers = useQuery({
    queryKey: queryKeys.customers.list(query),
    queryFn: ({ signal }) => api.customers.list(query, { signal }),
    enabled: ready && can('customers.read'),
  });
  const assets = useQuery({
    queryKey: queryKeys.catalog.assets(query),
    queryFn: ({ signal }) => api.assets.list(query, { signal }),
    enabled: ready && can('inventory.read'),
  });

  useEffect(() => {
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key.toLowerCase() !== 'k' || !(event.metaKey || event.ctrlKey)) return;
      // The search is drawn twice (top bar and phone menu); only the visible one answers.
      if (!input.current || input.current.offsetParent === null) return;
      event.preventDefault();
      input.current.focus();
      input.current.select();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (event.target instanceof Node && !container.current?.contains(event.target)) {
        setOpenOn(null);
      }
    }
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const sources = [
    { key: 'bookings' as const, result: bookings },
    { key: 'customers' as const, result: customers },
    { key: 'assets' as const, result: assets },
  ].filter((source) => can(GROUPS[source.key].permission));

  const encoded = encodeURIComponent(term);
  const groups: Group[] = [];
  for (const { key, result } of sources) {
    const data = result.data;
    if (!data || data.items.length === 0) continue;
    const options: Option[] =
      key === 'bookings'
        ? (bookings.data?.items ?? []).map((booking) => ({
            key: `booking-${booking.id}`,
            href: `/app/bookings/${booking.id}`,
            title: booking.reference,
            subtitle: [booking.customer.displayName, booking.itemSummary]
              .filter(Boolean)
              .join(' · '),
            icon: BookOpenCheck,
          }))
        : key === 'customers'
          ? (customers.data?.items ?? []).map((customer) => ({
              key: `customer-${customer.id}`,
              href: `/app/customers/${customer.id}`,
              title: customer.displayName,
              subtitle: customer.email ?? customer.phone,
              icon: Contact,
            }))
          : (assets.data?.items ?? []).map((asset) => ({
              key: `asset-${asset.id}`,
              href: `/app/assets/${asset.id}`,
              title: asset.assetTag,
              subtitle: [asset.product.name, asset.serialNumber].filter(Boolean).join(' · '),
              icon: ScanBarcode,
            }));
    if (data.pagination.total > data.items.length) {
      options.push({
        key: `${key}-all`,
        href: `${GROUPS[key].list}?q=${encoded}`,
        title: `See all ${data.pagination.total.toLocaleString()} ${GROUPS[key].label.toLowerCase()}`,
        icon: ArrowRight,
        seeAll: true,
      });
    }
    groups.push({ key, label: GROUPS[key].label, options });
  }

  const flat = groups.flatMap((group) => group.options);
  const loading = typed !== term || sources.some(({ result }) => result.isFetching && !result.data);
  const failed = sources.some(({ result }) => result.isError);
  const activeOption = active >= 0 ? flat[active] : undefined;

  function go(option: Option) {
    setOpenOn(null);
    setText('');
    setActive(-1);
    input.current?.blur();
    router.push(option.href);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape') {
      if (open) {
        event.preventDefault();
        setOpenOn(null);
      } else if (text) {
        setText('');
      }
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        setOpenOn(pathname);
        return;
      }
      if (flat.length === 0) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((current) => (current + step + flat.length) % flat.length);
      return;
    }
    if (event.key === 'Enter') {
      const chosen = activeOption ?? flat[0];
      if (open && chosen) {
        event.preventDefault();
        go(chosen);
      }
    }
  }

  const status = !open
    ? ''
    : loading
      ? 'Searching'
      : flat.length === 0
        ? `Nothing matches ${typed}`
        : `${flat.filter((option) => !option.seeAll).length} results`;

  let index = -1;

  return (
    <div ref={container} className={cn('relative w-full', className)}>
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute left-4 top-1/2 size-4.5 -translate-y-1/2 text-muted-foreground"
      />
      <input
        ref={input}
        type="search"
        role="combobox"
        aria-label="Search bookings, customers, and assets"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={
          open && activeOption ? `${optionPrefix}-${activeOption.key}` : undefined
        }
        autoComplete="off"
        spellCheck={false}
        maxLength={MAX_LENGTH}
        value={text}
        placeholder="Search bookings, customers, or assets…"
        onChange={(event) => {
          setText(event.target.value);
          setActive(-1);
          setOpenOn(pathname);
        }}
        onFocus={() => setOpenOn(pathname)}
        onKeyDown={onKeyDown}
        className="h-11 w-full rounded-full border border-transparent bg-muted pl-11 pr-16 text-sm text-foreground transition-colors placeholder:text-muted-foreground hover:border-border focus-visible:border-ring focus-visible:bg-card focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/20 [&::-webkit-search-cancel-button]:hidden"
      />
      <kbd
        aria-hidden="true"
        className="pointer-events-none absolute right-3.5 top-1/2 hidden -translate-y-1/2 rounded-md border border-border bg-card px-1.5 py-0.5 font-sans text-[0.6875rem] font-medium text-muted-foreground sm:block"
      >
        {isMac ? '⌘K' : 'Ctrl K'}
      </kbd>
      <p role="status" className="sr-only">
        {status}
      </p>

      {open && (
        <div
          id={listId}
          role="listbox"
          aria-label="Search results"
          className="absolute inset-x-0 top-full z-40 mt-2 max-h-[min(28rem,calc(100dvh-6rem))] overflow-y-auto rounded-xl border border-border bg-card p-1.5 text-card-foreground shadow-raised animate-pop"
        >
          {groups.map((group) => (
            <div key={group.key} role="group" aria-label={group.label} className="py-1">
              <p
                aria-hidden="true"
                className="px-2.5 pb-1 pt-1.5 text-[0.6875rem] font-semibold uppercase tracking-wider text-muted-foreground"
              >
                {group.label}
              </p>
              {group.options.map((option) => {
                index += 1;
                const position = index;
                const selected = position === active;
                return (
                  <div
                    key={option.key}
                    id={`${optionPrefix}-${option.key}`}
                    role="option"
                    aria-selected={selected}
                    // Keeps focus in the input, so typing can go on after a click lands.
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setActive(position)}
                    onClick={() => go(option)}
                    className={cn(
                      'flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-sm',
                      selected && 'bg-muted',
                      option.seeAll && 'text-primary',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'flex size-8 shrink-0 items-center justify-center rounded-lg [&_svg]:size-4',
                        option.seeAll ? 'bg-transparent' : 'bg-primary/10 text-primary',
                      )}
                    >
                      <option.icon />
                    </span>
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate font-medium">{option.title}</span>
                      {option.subtitle && (
                        <span className="truncate text-xs text-muted-foreground">
                          {option.subtitle}
                        </span>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          ))}

          {loading && flat.length === 0 && (
            <p className="flex items-center gap-2 px-2.5 py-3 text-sm text-muted-foreground">
              <Spinner /> Searching…
            </p>
          )}
          {!loading && flat.length === 0 && !failed && (
            <p className="px-2.5 py-3 text-sm text-muted-foreground">
              Nothing matches &ldquo;{typed}&rdquo;.
            </p>
          )}
          {failed && (
            <p className="px-2.5 py-2 text-xs text-destructive">
              Some results could not be loaded. Try again in a moment.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
