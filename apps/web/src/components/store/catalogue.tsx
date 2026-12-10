'use client';

import { Button, Card, EmptyState, Input, Label, Pagination, Select } from '@rentflow/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { PackageOpen, Search, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { ErrorState } from '@/components/data-state';
import { useUrlView } from '@/components/list/use-url-view';
import { api } from '@/lib/api';
import { storeKeys } from '@/lib/store-keys';
import { parseChoice, parseId, parsePage } from '@/lib/url-state';
import { useDebounced } from '@/lib/use-debounced';
import { ProductCard, ProductGridSkeleton } from './product-card';
import { useStore } from './store-context';
import { FOCUS_RING, PageHeading } from './store-ui';

const PAGE_SIZE = 12;
const SEARCH_MAX_LENGTH = 80;
const SORTS = ['name', 'newest', 'price_asc', 'price_desc'] as const;
/** Beside the category column the grid has room for three cards, not four. */
const GRID = 'grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3';
const SORT_LABELS: Record<(typeof SORTS)[number], string> = {
  name: 'Name',
  newest: 'Newest first',
  price_asc: 'Price: low to high',
  price_desc: 'Price: high to low',
};

/** The catalogue: search, filters, and sort live in the address so a view can be shared. */
export function Catalogue() {
  const { slug, info, href } = useStore();
  const { params, show } = useUrlView();
  const ids = { q: useId(), category: useId(), branch: useId(), sort: useId() };

  const categorySlug = (params.get('category') ?? '').trim().toLowerCase();
  const view = {
    q: (params.get('q') ?? '').trim().slice(0, SEARCH_MAX_LENGTH),
    // A category that no longer exists is ignored rather than shown as an empty shop.
    category: info.categories.some((category) => category.slug === categorySlug)
      ? categorySlug
      : undefined,
    branch: info.branches.find((branch) => branch.id === parseId(params.get('branch')))?.id,
    sort: parseChoice(params.get('sort'), SORTS),
    page: parsePage(params.get('page')),
  };
  const filtered = Boolean(view.q || view.category || view.branch);

  // The search box applies itself once typing stops. `applied` is what this
  // component last put in the address, so its own change does not reset the box
  // while back and forward navigation still does.
  const [text, setText] = useState(view.q);
  const settled = useDebounced(text.trim(), 400);
  const applied = useRef(view.q);
  const latest = useRef({ view, show });
  latest.current = { view, show };

  useEffect(() => {
    if (view.q !== applied.current) {
      applied.current = view.q;
      setText(view.q);
    }
  }, [view.q]);

  useEffect(() => {
    if (settled === applied.current) return;
    applied.current = settled;
    latest.current.show({ ...latest.current.view, q: settled, page: 1 });
  }, [settled]);

  const query = {
    page: view.page,
    pageSize: PAGE_SIZE,
    q: view.q || undefined,
    category: view.category,
    branchId: view.branch,
    sort: view.sort ?? 'name',
  };
  const products = useQuery({
    queryKey: storeKeys.products(slug, query),
    queryFn: ({ signal }) => api.store(slug).products(query, { signal }),
    placeholderData: keepPreviousData,
  });

  // Sub-categories are listed under their parent.
  const parents = info.categories.filter((category) => category.parentId === null);
  const orphans = info.categories.filter(
    (category) =>
      category.parentId !== null && !parents.some((parent) => parent.id === category.parentId),
  );
  const categoryOptions = [
    ...parents.flatMap((parent) => [
      { slug: parent.slug, label: parent.name, name: parent.name, child: false },
      ...info.categories
        .filter((category) => category.parentId === parent.id)
        .map((child) => ({
          slug: child.slug,
          label: `${parent.name} › ${child.name}`,
          name: child.name,
          child: true,
        })),
    ]),
    ...orphans.map((category) => ({
      slug: category.slug,
      label: category.name,
      name: category.name,
      child: false,
    })),
  ];
  const chosenCategory = categoryOptions.find((option) => option.slug === view.category);
  const chosenBranch = info.branches.find((branch) => branch.id === view.branch);

  function clearFilters() {
    applied.current = '';
    setText('');
    show({ sort: view.sort });
  }

  const categoryButton = (active: boolean, child: boolean) =>
    `flex w-full items-center rounded-lg py-2 pr-3 text-left text-sm transition-colors ${FOCUS_RING} ${
      child ? 'pl-6' : 'pl-3'
    } ${
      active
        ? 'bg-secondary font-semibold text-secondary-foreground'
        : 'text-muted-foreground hover:bg-muted hover:text-foreground'
    }`;
  const chip = `inline-flex max-w-full items-center gap-1.5 rounded-full border border-border bg-card py-1 pl-3 pr-2 text-sm font-medium hover:bg-muted ${FOCUS_RING}`;

  return (
    <>
      <PageHeading
        title="Products"
        description={
          info.onlineBooking
            ? 'Choose a product to see when it is free and what it costs, then book it.'
            : 'Choose a product to see when it is free and what it costs.'
        }
      />

      <div className="grid items-start gap-6 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-8">
        {categoryOptions.length > 0 && (
          <nav
            aria-label="Categories"
            className="sticky top-24 hidden max-h-[calc(100dvh-7rem)] flex-col gap-2 overflow-y-auto rounded-2xl border border-border bg-card p-3 shadow-card scrollbar-thin lg:flex"
          >
            <h2 className="px-3 pt-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Categories
            </h2>
            <ul className="flex flex-col gap-0.5">
              <li>
                <button
                  type="button"
                  aria-current={view.category ? undefined : 'true'}
                  onClick={() => show({ ...view, category: undefined, page: 1 })}
                  className={categoryButton(!view.category, false)}
                >
                  All categories
                </button>
              </li>
              {categoryOptions.map((option) => (
                <li key={option.slug}>
                  <button
                    type="button"
                    aria-current={view.category === option.slug ? 'true' : undefined}
                    onClick={() => show({ ...view, category: option.slug, page: 1 })}
                    className={categoryButton(view.category === option.slug, option.child)}
                  >
                    <span className="min-w-0 break-words">{option.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          </nav>
        )}

        <div
          className={`flex min-w-0 flex-col gap-5 ${categoryOptions.length > 0 ? '' : 'lg:col-span-2'}`}
        >
          <form
            role="search"
            onSubmit={(event) => event.preventDefault()}
            className="grid grid-cols-2 gap-3 rounded-2xl border border-border bg-card p-4 shadow-card lg:flex lg:items-end"
          >
            <div className="col-span-2 flex min-w-0 flex-col gap-1.5 lg:flex-1">
              <Label htmlFor={ids.q}>Search</Label>
              <div className="relative">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  id={ids.q}
                  type="search"
                  value={text}
                  maxLength={SEARCH_MAX_LENGTH}
                  placeholder="What are you looking for?"
                  autoComplete="off"
                  className="pl-9"
                  onChange={(event) => setText(event.target.value)}
                />
              </div>
            </div>
            {categoryOptions.length > 0 && (
              <div className="flex min-w-0 flex-col gap-1.5 lg:hidden">
                <Label htmlFor={ids.category}>Category</Label>
                <Select
                  id={ids.category}
                  value={view.category ?? ''}
                  onChange={(event) =>
                    show({ ...view, category: event.target.value || undefined, page: 1 })
                  }
                >
                  <option value="">All categories</option>
                  {categoryOptions.map((option) => (
                    <option key={option.slug} value={option.slug}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              </div>
            )}
            {info.branches.length > 1 && (
              <div className="flex min-w-0 flex-col gap-1.5 lg:w-44">
                <Label htmlFor={ids.branch}>Branch</Label>
                <Select
                  id={ids.branch}
                  value={view.branch ?? ''}
                  onChange={(event) =>
                    show({ ...view, branch: event.target.value || undefined, page: 1 })
                  }
                >
                  <option value="">All branches</option>
                  {info.branches.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.name}
                    </option>
                  ))}
                </Select>
              </div>
            )}
            <div className="flex min-w-0 flex-col gap-1.5 lg:w-44">
              <Label htmlFor={ids.sort}>Sort by</Label>
              <Select
                id={ids.sort}
                value={view.sort ?? 'name'}
                onChange={(event) => {
                  const sort = parseChoice(event.target.value, SORTS);
                  show({ ...view, sort: sort === 'name' ? undefined : sort, page: 1 });
                }}
              >
                {SORTS.map((sort) => (
                  <option key={sort} value={sort}>
                    {SORT_LABELS[sort]}
                  </option>
                ))}
              </Select>
            </div>
          </form>

          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-auto text-sm font-medium text-muted-foreground" aria-live="polite">
              {products.data
                ? `${products.data.pagination.total.toLocaleString()} ${
                    products.data.pagination.total === 1 ? 'product' : 'products'
                  }`
                : 'Products'}
            </h2>
            {view.q && (
              <button
                type="button"
                className={chip}
                onClick={() => {
                  applied.current = '';
                  setText('');
                  show({ ...view, q: '', page: 1 });
                }}
              >
                <span className="truncate">Search: {view.q}</span>
                <X aria-hidden="true" className="size-3.5 shrink-0" />
                <span className="sr-only">Remove</span>
              </button>
            )}
            {chosenCategory && (
              <button
                type="button"
                className={chip}
                onClick={() => show({ ...view, category: undefined, page: 1 })}
              >
                <span className="truncate">{chosenCategory.label}</span>
                <X aria-hidden="true" className="size-3.5 shrink-0" />
                <span className="sr-only">Remove</span>
              </button>
            )}
            {chosenBranch && (
              <button
                type="button"
                className={chip}
                onClick={() => show({ ...view, branch: undefined, page: 1 })}
              >
                <span className="truncate">{chosenBranch.name}</span>
                <X aria-hidden="true" className="size-3.5 shrink-0" />
                <span className="sr-only">Remove</span>
              </button>
            )}
            {filtered && (
              <Button variant="ghost" size="sm" onClick={clearFilters}>
                Clear the filters
              </Button>
            )}
          </div>

          {products.isPending ? (
            <ProductGridSkeleton count={6} className={GRID} />
          ) : products.isError ? (
            <Card>
              <ErrorState
                subject="the products"
                error={products.error}
                onRetry={() => void products.refetch()}
                retrying={products.isFetching}
              />
            </Card>
          ) : products.data.items.length === 0 ? (
            <Card className="rounded-2xl">
              <EmptyState
                icon={<PackageOpen />}
                title={filtered ? 'No products match your search' : 'Nothing to rent yet'}
                description={
                  filtered
                    ? 'Try other words or remove a filter.'
                    : 'This business has not listed any products. Check back soon.'
                }
                action={
                  view.page > 1 ? (
                    <Button variant="outline" onClick={() => show({ ...view, page: 1 })}>
                      Back to the first page
                    </Button>
                  ) : filtered ? (
                    <Button variant="outline" onClick={clearFilters}>
                      Clear the filters
                    </Button>
                  ) : undefined
                }
              />
            </Card>
          ) : (
            <>
              <ul
                aria-busy={products.isPlaceholderData}
                className={`${GRID} ${products.isPlaceholderData ? 'opacity-60' : ''}`}
              >
                {products.data.items.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    currency={info.currency}
                    href={href(`/products/${product.slug}`)}
                  />
                ))}
              </ul>
              <Pagination
                page={products.data.pagination.page}
                totalPages={products.data.pagination.totalPages}
                disabled={products.isPlaceholderData}
                onPageChange={(page) => show({ ...view, page })}
              />
            </>
          )}
        </div>
      </div>
    </>
  );
}
