'use client';

import { INVENTORY_MODEL_LABELS, type ProductSummary } from '@rentflow/types';
import { Spinner, cn } from '@rentflow/ui';
import { Check, Package, Plus, Search, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';

interface ProductAdderProps {
  products: readonly ProductSummary[];
  loading: boolean;
  /** Products already on the booking, marked in the list. */
  added: ReadonlySet<string>;
  onAdd: (product: ProductSummary) => void;
  /** No more lines can be added. */
  full: boolean;
  error?: string;
}

/** Finds an active product by name or SKU and adds it to the booking as a line of its own. */
export function ProductAdder({ products, loading, added, onAdd, full, error }: ProductAdderProps) {
  const inputId = useId();
  const listId = useId();
  const hintId = useId();
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);

  // A click anywhere else closes the list.
  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (!boxRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const typed = search.trim().toLowerCase();
  const matches = products.filter(
    (product) =>
      !typed ||
      product.name.toLowerCase().includes(typed) ||
      (product.sku ?? '').toLowerCase().includes(typed),
  );
  const current = Math.min(active, Math.max(matches.length - 1, 0));
  const showList = open && !full;

  function choose(index: number) {
    const product = matches[index];
    if (!product) return;
    onAdd(product);
    setSearch('');
    setActive(0);
    setOpen(false);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((current + step + matches.length) % Math.max(matches.length, 1));
    } else if (event.key === 'Enter') {
      if (showList && matches.length > 0) {
        event.preventDefault();
        choose(current);
      }
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      setOpen(false);
    }
  }

  const optionId = (index: number) => `${listId}-${index}`;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="text-sm font-medium">
        Add a product
      </label>
      <div ref={boxRef} className="relative">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <input
          id={inputId}
          type="search"
          role="combobox"
          autoComplete="off"
          maxLength={80}
          disabled={full}
          placeholder={
            full ? 'A booking holds at most 20 products' : 'Search products by name or SKU'
          }
          aria-autocomplete="list"
          aria-expanded={showList}
          aria-controls={showList ? listId : undefined}
          aria-activedescendant={showList && matches.length > 0 ? optionId(current) : undefined}
          aria-describedby={hintId}
          aria-invalid={error ? true : undefined}
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onKeyDown={onKeyDown}
          className="h-11 w-full rounded-xl border border-foreground/15 bg-muted/40 pl-9 pr-9 text-sm outline-none transition-[border-color,box-shadow,background-color] placeholder:text-muted-foreground hover:border-foreground/30 focus-visible:border-primary/60 focus-visible:bg-card focus-visible:ring-4 focus-visible:ring-ring/15 disabled:opacity-60 aria-invalid:border-destructive [&::-webkit-search-cancel-button]:hidden"
        />
        {search && (
          <button
            type="button"
            aria-label="Clear the product search"
            onClick={() => setSearch('')}
            className="absolute right-2 top-1/2 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        )}

        {showList && (
          <div className="absolute inset-x-0 top-full z-30 mt-1.5 overflow-hidden rounded-xl border border-border bg-card shadow-xl">
            {loading ? (
              <p
                role="status"
                className="flex items-center gap-2 px-3 py-3 text-sm text-muted-foreground"
              >
                <Spinner /> Loading products…
              </p>
            ) : matches.length === 0 ? (
              <p className="px-3 py-3 text-sm text-muted-foreground">
                {products.length === 0
                  ? 'There are no active products to book yet.'
                  : `No active product matches “${search.trim()}”.`}
              </p>
            ) : null}
            <ul
              id={listId}
              role="listbox"
              aria-label="Products"
              className="max-h-80 overflow-y-auto"
            >
              {!loading &&
                matches.map((product, index) => {
                  const already = added.has(product.id);
                  return (
                    <li
                      key={product.id}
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
                      <span
                        aria-hidden="true"
                        className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"
                      >
                        <Package className="size-4" />
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate font-medium">{product.name}</span>
                        <span className="truncate text-xs text-muted-foreground">
                          {[product.sku, INVENTORY_MODEL_LABELS[product.inventoryModel]]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </span>
                      {already ? (
                        <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                          <Check aria-hidden="true" className="size-3.5" />
                          Added
                        </span>
                      ) : (
                        <Plus
                          aria-hidden="true"
                          className="size-4 shrink-0 text-muted-foreground"
                        />
                      )}
                    </li>
                  );
                })}
            </ul>
          </div>
        )}
      </div>
      <p id={hintId} className="text-xs text-muted-foreground">
        Each product you pick is added below with its own quantity.
      </p>
      {error && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
