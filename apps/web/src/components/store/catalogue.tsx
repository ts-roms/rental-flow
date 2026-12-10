'use client';

import { Button, Card, EmptyState, Input, Label, Pagination, Select } from '@rentflow/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { PackageOpen } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { ErrorState } from '@/components/data-state';
import { useUrlView } from '@/components/list/use-url-view';
import { api } from '@/lib/api';
import { storeKeys } from '@/lib/store-keys';
import { parseChoice, parseId, parsePage } from '@/lib/url-state';
import { useDebounced } from '@/lib/use-debounced';
import { PRODUCT_GRID, ProductCard, ProductGridSkeleton } from './product-card';
import { useStore } from './store-context';

const PAGE_SIZE = 12;
const SEARCH_MAX_LENGTH = 80;
const SORTS = ['name', 'newest', 'price_asc', 'price_desc'] as const;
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
      { slug: parent.slug, label: parent.name },
      ...info.categories
        .filter((category) => category.parentId === parent.id)
        .map((child) => ({ slug: child.slug, label: `${parent.name} › ${child.name}` })),
    ]),
    ...orphans.map((category) => ({ slug: category.slug, label: category.name })),
  ];

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Products</h1>

      <form
        role="search"
        onSubmit={(event) => event.preventDefault()}
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
      >
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={ids.q}>Search</Label>
          <Input
            id={ids.q}
            type="search"
            value={text}
            maxLength={SEARCH_MAX_LENGTH}
            placeholder="What are you looking for?"
            autoComplete="off"
            onChange={(event) => setText(event.target.value)}
          />
        </div>
        {categoryOptions.length > 0 && (
          <div className="flex flex-col gap-1.5">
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
          <div className="flex flex-col gap-1.5">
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
        <div className="flex flex-col gap-1.5">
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

      {products.isPending ? (
        <ProductGridSkeleton count={8} />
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
        <Card>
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
                <Button
                  variant="outline"
                  onClick={() => {
                    applied.current = '';
                    setText('');
                    show({ sort: view.sort });
                  }}
                >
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
            className={`${PRODUCT_GRID} ${products.isPlaceholderData ? 'opacity-60' : ''}`}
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
    </>
  );
}
