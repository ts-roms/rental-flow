'use client';

import { PricingErrorCodes } from '@rentflow/types';
import { Alert, EmptyState, Field, Input, Select } from '@rentflow/ui';
import { quoteSchema, type QuoteBody } from '@rentflow/validation';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Calculator } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useActiveBranches } from '@/components/inventory/use-active-branches';
import { useUrlView } from '@/components/list/use-url-view';
import {
  apiFieldErrors,
  issueErrors,
  wholeNumber,
  type FieldErrors,
} from '@/components/pricing/form-issues';
import { AddOnChoices } from '@/components/pricing/add-on-choices';
import { QuoteResult } from '@/components/pricing/quote-result';
import { SubmitButton } from '@/components/submit-button';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { errorMessage, hasErrorCode } from '@/lib/errors';
import { localInputToIso, toLocalInputValue } from '@/lib/format';
import { useAllProductOptions, useProduct } from '@/lib/queries';
import { queryKeys } from '@/lib/query-keys';
import { parseId } from '@/lib/url-state';

interface Draft {
  productId: string;
  variantId: string;
  branchId: string;
  start: string;
  end: string;
  quantity: string;
  customerTag: string;
  discountCode: string;
  /** Chosen add-ons and how many of each, as typed. */
  addOns: Readonly<Record<string, string>>;
}

/** Tomorrow at 09:00 for one day: a period most rental rules accept. */
function defaultPeriod(): { start: string; end: string } {
  const start = new Date();
  start.setDate(start.getDate() + 1);
  start.setHours(9, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { start: toLocalInputValue(start), end: toLocalInputValue(end) };
}

/** Works out the price of one rental, with every part of the calculation shown. */
export function QuoteTab() {
  const { can } = useAuth();
  const { params } = useUrlView();
  const canBrowse = can('catalog.read');
  const { branches, ready } = useActiveBranches();
  const [draft, setDraft] = useState<Draft>(() => ({
    productId: parseId(params.get('product')) ?? '',
    variantId: '',
    branchId: '',
    ...defaultPeriod(),
    quantity: '1',
    customerTag: '',
    discountCode: '',
    addOns: {},
  }));
  const [errors, setErrors] = useState<FieldErrors>({});

  const products = useAllProductOptions({ enabled: canBrowse });
  const product = useProduct(canBrowse && draft.productId ? draft.productId : undefined);
  const addOns = useQuery({
    queryKey: queryKeys.pricing.addOns({ productId: draft.productId }),
    queryFn: ({ signal }) => api.pricing.addOns.list({ productId: draft.productId }, { signal }),
    enabled: Boolean(draft.productId),
  });
  const quote = useMutation({ mutationFn: (body: QuoteBody) => api.pricing.quote(body) });

  const listed = (products.data?.items ?? []).filter(
    (item) => item.status !== 'ARCHIVED' || item.id === draft.productId,
  );
  // A product opened from its own page stays selectable when it is beyond the first hundred.
  const productOptions =
    product.data && !listed.some((item) => item.id === product.data.id)
      ? [product.data, ...listed]
      : listed;
  const variants = product.data?.variants.filter((variant) => variant.isActive) ?? [];
  // With a single branch there is nothing to choose.
  const branchId = draft.branchId || (branches.length === 1 ? (branches[0]?.id ?? '') : '');

  function change(patch: Partial<Draft>) {
    setDraft((current) => ({ ...current, ...patch }));
    setErrors({});
    // A quote on screen belongs to the entries it was made from.
    quote.reset();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const found: Record<string, string> = {};
    if (!draft.productId) found.productId = 'Choose a product';
    if (!branchId) found.branchId = 'Choose a branch';
    if (!draft.start) found.start = 'Enter when the rental starts';
    if (!draft.end) found.end = 'Enter when the rental ends';
    const chosen = Object.entries(draft.addOns).map(([addOnId, quantity]) => ({
      addOnId,
      quantity: wholeNumber(quantity) ?? Number.NaN,
    }));
    for (const item of chosen) {
      if (!(item.quantity >= 1 && item.quantity <= 1000)) {
        found[`addOn.${item.addOnId}`] = 'Enter how many, from 1 to 1000';
      }
    }
    if (Object.keys(found).length > 0) {
      setErrors(found);
      return;
    }
    const parsed = quoteSchema.safeParse({
      productId: draft.productId,
      variantId: draft.variantId || null,
      branchId,
      start: localInputToIso(draft.start),
      end: localInputToIso(draft.end),
      quantity: wholeNumber(draft.quantity) ?? Number.NaN,
      addOns: chosen,
      discountCode: draft.discountCode,
      customerTag: draft.customerTag,
    });
    if (!parsed.success) {
      setErrors(issueErrors(parsed.error.issues));
      return;
    }
    setErrors({});
    quote.mutate(parsed.data, { onError: (error) => setErrors(apiFieldErrors(error)) });
  }

  if (!canBrowse) {
    return (
      <EmptyState
        icon={<Calculator />}
        title="A quote starts from a product"
        description="Your role cannot see the catalogue, so there is no product to choose. Ask an owner or administrator for access to products."
      />
    );
  }

  const noRate = hasErrorCode(quote.error, PricingErrorCodes.NO_RATE);

  return (
    <div className="grid gap-6 p-5 lg:grid-cols-2">
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Field
          label="Product"
          hint={
            (products.data?.pagination.totalPages ?? 1) > 1
              ? 'The first 100 products by name are listed.'
              : undefined
          }
          error={errors.productId}
        >
          {(props) => (
            <Select
              {...props}
              value={draft.productId}
              disabled={products.isPending}
              onChange={(event) =>
                change({ productId: event.target.value, variantId: '', addOns: {} })
              }
            >
              <option value="">{products.isPending ? 'Loading…' : 'Choose…'}</option>
              {productOptions.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.sku ? `${item.name} (${item.sku})` : item.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {products.isError && (
          <Alert variant="danger" title="We could not load the products">
            {errorMessage(products.error)}
          </Alert>
        )}
        {variants.length > 0 && (
          <Field
            label="Variant"
            hint="Choose one when its price differs from the others."
            error={errors.variantId}
          >
            {(props) => (
              <Select
                {...props}
                value={draft.variantId}
                onChange={(event) => change({ variantId: event.target.value })}
              >
                <option value="">Any variant</option>
                {variants.map((variant) => (
                  <option key={variant.id} value={variant.id}>
                    {variant.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        <Field
          label="Branch"
          hint={ready && branches.length === 0 ? 'No branch is available to you.' : undefined}
          error={errors.branchId}
        >
          {(props) => (
            <Select
              {...props}
              value={branchId}
              onChange={(event) => change({ branchId: event.target.value })}
            >
              <option value="">Choose…</option>
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <Field label="Starts" hint="In your own local time." error={errors.start}>
            {(props) => (
              <Input
                type="datetime-local"
                {...props}
                value={draft.start}
                onChange={(event) => change({ start: event.target.value })}
              />
            )}
          </Field>
          <Field label="Ends" error={errors.end}>
            {(props) => (
              <Input
                type="datetime-local"
                {...props}
                value={draft.end}
                onChange={(event) => change({ end: event.target.value })}
              />
            )}
          </Field>
        </div>
        <div className="grid items-start gap-4 sm:grid-cols-3">
          <Field label="Quantity" error={errors.quantity}>
            {(props) => (
              <Input
                type="number"
                min={1}
                step={1}
                {...props}
                value={draft.quantity}
                onChange={(event) => change({ quantity: event.target.value })}
              />
            )}
          </Field>
          <Field
            label="Customer group (optional)"
            hint="For group prices, such as VIP."
            error={errors.customerTag}
          >
            {(props) => (
              <Input
                autoComplete="off"
                maxLength={40}
                {...props}
                value={draft.customerTag}
                onChange={(event) => change({ customerTag: event.target.value })}
              />
            )}
          </Field>
          <Field label="Discount code (optional)" error={errors.discountCode}>
            {(props) => (
              <Input
                autoComplete="off"
                autoCapitalize="characters"
                maxLength={32}
                className="uppercase"
                {...props}
                value={draft.discountCode}
                onChange={(event) => change({ discountCode: event.target.value })}
              />
            )}
          </Field>
        </div>

        {addOns.isError ? (
          <Alert variant="danger" title="We could not load the add-ons for this product">
            {errorMessage(addOns.error)}
          </Alert>
        ) : (
          addOns.data && (
            <AddOnChoices
              addOns={addOns.data}
              chosen={draft.addOns}
              errors={errors}
              onChange={(next) => change({ addOns: next })}
            />
          )
        )}
        {errors.addOns && (
          <p role="alert" className="text-xs font-medium text-destructive">
            {errors.addOns}
          </p>
        )}

        <div>
          <SubmitButton pending={quote.isPending}>
            <Calculator aria-hidden="true" />
            Get quote
          </SubmitButton>
        </div>
      </form>

      <div aria-live="polite" className="lg:sticky lg:top-24 lg:self-start">
        {quote.isError ? (
          <Alert
            variant={noRate ? 'warning' : 'danger'}
            title={noRate ? 'This product has no price yet' : 'We could not work out the price'}
          >
            <p>{errorMessage(quote.error)}</p>
            {noRate && draft.productId && (
              <p className="mt-2">
                <TextLink href={`/app/products/${draft.productId}`}>
                  Set rates on the product page
                </TextLink>
              </p>
            )}
          </Alert>
        ) : quote.data ? (
          <QuoteResult quote={quote.data} />
        ) : (
          <EmptyState
            icon={<Calculator />}
            title="No quote yet"
            description="Choose a product, a branch, and a period, then get a quote to see the full price."
            className="rounded-md border border-dashed border-border"
          />
        )}
      </div>
    </div>
  );
}
