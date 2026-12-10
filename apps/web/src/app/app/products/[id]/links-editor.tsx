'use client';

import {
  PRODUCT_LINK_TYPES,
  type ProductDetail,
  type ProductLinkInfo,
  type ProductLinkType,
  type ProductSummary,
} from '@rentflow/types';
import { Alert, Button, Checkbox, Input, Label, Select, Spinner, useToast } from '@rentflow/ui';
import { productLinksSchema } from '@rentflow/validation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, X } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { LINK_TYPE_LABELS } from '@/components/catalog/labels';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';
import { parseChoice } from '@/lib/url-state';

const SINGULAR: Record<ProductLinkType, string> = {
  BUNDLE_COMPONENT: 'Bundle component',
  ACCESSORY: 'Accessory',
  ADD_ON: 'Add-on',
};

const EXPLANATIONS: Record<ProductLinkType, string> = {
  BUNDLE_COMPONENT: 'Rented together with this product as one package.',
  ACCESSORY: 'Goes out with this product, such as a charger or a case.',
  ADD_ON: 'Offered to the customer as an extra.',
};

/** A link while it is edited. Quantity is text until it is saved. */
interface Draft {
  type: ProductLinkType;
  product: ProductLinkInfo['linkedProduct'];
  quantity: string;
  isRequired: boolean;
}

function SearchResults({
  term,
  exclude,
  addLabel,
  isLinked,
  disabled,
  onAdd,
}: {
  term: string;
  /** The product being edited, which cannot be linked to itself. */
  exclude: string;
  addLabel: string;
  isLinked: (productId: string) => boolean;
  disabled: boolean;
  onAdd: (product: ProductSummary) => void;
}) {
  const query = { q: term, pageSize: 10, sort: 'name' };
  const results = useQuery({
    queryKey: queryKeys.catalog.products(query),
    queryFn: ({ signal }) => api.products.list(query, { signal }),
  });

  if (results.isPending) {
    return (
      <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner /> Searching…
      </p>
    );
  }
  if (results.isError) return <Alert variant="danger">{errorMessage(results.error)}</Alert>;
  const found = results.data.items.filter((item) => item.id !== exclude);
  if (found.length === 0) {
    return <p className="text-sm text-muted-foreground">No other product matches.</p>;
  }
  return (
    <ul className="divide-y divide-border rounded-md border border-border">
      {found.map((item) => {
        const linked = isLinked(item.id);
        return (
          <li key={item.id} className="flex items-center justify-between gap-3 p-3">
            <span className="flex min-w-0 flex-col text-sm">
              <span className="font-medium">{item.name}</span>
              <span className="text-xs text-muted-foreground">
                {[item.sku, item.category.name].filter(Boolean).join(' · ')}
              </span>
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={linked || disabled}
              aria-label={`Add ${item.name} as ${addLabel}`}
              onClick={() => onAdd(item)}
            >
              {linked ? 'Added' : 'Add'}
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

/** Edits the whole list of a product's links, which is saved in one piece. */
export function LinksEditor({ product, onDone }: { product: ProductDetail; onDone: () => void }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const baseId = useId();
  const [links, setLinks] = useState<Draft[]>(() =>
    product.links.map((link) => ({
      type: link.type,
      product: link.linkedProduct,
      quantity: String(link.quantity),
      isRequired: link.isRequired,
    })),
  );
  const [addAs, setAddAs] = useState<ProductLinkType>('ACCESSORY');
  const [term, setTerm] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  function change(next: Draft[]) {
    setLinks(next);
    setMessage(null);
  }

  function onSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = new FormData(event.currentTarget).get('q');
    setTerm(typeof q === 'string' ? q.trim() : '');
  }

  async function save() {
    const parsed = productLinksSchema.safeParse({
      links: links.map((link) => ({
        type: link.type,
        linkedProductId: link.product.id,
        quantity: /^\d+$/.test(link.quantity.trim()) ? Number(link.quantity) : Number.NaN,
        isRequired: link.isRequired,
      })),
    });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      setMessage(
        issue?.path.at(-1) === 'quantity'
          ? 'Every quantity must be a whole number from 1 to 1000.'
          : (issue?.message ?? 'The links are not valid.'),
      );
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      const saved = await api.products.setLinks(product.id, parsed.data);
      queryClient.setQueryData(queryKeys.catalog.product(saved.id), saved);
      toast({ title: 'Links saved', description: product.name });
      onDone();
      await queryClient.invalidateQueries({ queryKey: queryKeys.catalog.all });
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      {message && <Alert variant="danger">{message}</Alert>}

      <section className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold">Linked products</h3>
        {links.length === 0 && (
          <p className="text-sm text-muted-foreground">
            Nothing is linked yet. Search below to add.
          </p>
        )}
        {PRODUCT_LINK_TYPES.map((type) => {
          const group = links.filter((link) => link.type === type);
          if (group.length === 0) return null;
          return (
            <div key={type} className="flex flex-col gap-2">
              <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {LINK_TYPE_LABELS[type]}
              </span>
              <ul className="divide-y divide-border rounded-md border border-border">
                {group.map((link) => {
                  const id = `${baseId}-${type}-${link.product.id}`;
                  const patch = (update: Partial<Draft>) =>
                    change(links.map((other) => (other === link ? { ...link, ...update } : other)));
                  return (
                    <li key={link.product.id} className="flex flex-wrap items-center gap-3 p-3">
                      <span className="min-w-0 flex-1 text-sm font-medium">
                        {link.product.name}
                      </span>
                      <div className="flex items-center gap-2">
                        <Label htmlFor={`${id}-quantity`}>Quantity</Label>
                        <Input
                          id={`${id}-quantity`}
                          type="number"
                          min={1}
                          max={1000}
                          step={1}
                          className="w-20"
                          disabled={saving}
                          value={link.quantity}
                          onChange={(event) => patch({ quantity: event.target.value })}
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <Checkbox
                          id={`${id}-required`}
                          checked={link.isRequired}
                          disabled={saving}
                          onChange={(event) => patch({ isRequired: event.target.checked })}
                        />
                        <Label htmlFor={`${id}-required`}>Required</Label>
                      </div>
                      <Button
                        variant="ghost"
                        size="icon"
                        disabled={saving}
                        aria-label={`Remove ${link.product.name} from ${LINK_TYPE_LABELS[type].toLowerCase()}`}
                        onClick={() => change(links.filter((other) => other !== link))}
                      >
                        <X aria-hidden="true" />
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </section>

      <section className="flex flex-col gap-3 border-t border-border pt-4">
        <h3 className="text-sm font-semibold">Add a product</h3>
        <form onSubmit={onSearch} role="search" className="flex flex-wrap items-end gap-3">
          <div className="flex w-44 flex-col gap-1.5">
            <Label htmlFor={`${baseId}-as`}>Add as</Label>
            <Select
              id={`${baseId}-as`}
              value={addAs}
              onChange={(event) =>
                setAddAs(parseChoice(event.target.value, PRODUCT_LINK_TYPES) ?? 'ACCESSORY')
              }
            >
              {PRODUCT_LINK_TYPES.map((type) => (
                <option key={type} value={type}>
                  {SINGULAR[type]}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <Label htmlFor={`${baseId}-q`}>Find a product</Label>
            <Input
              id={`${baseId}-q`}
              name="q"
              type="search"
              maxLength={80}
              placeholder="Name or SKU"
              autoComplete="off"
            />
          </div>
          <Button type="submit" variant="outline">
            <Search aria-hidden="true" />
            Search
          </Button>
        </form>
        <p className="text-xs text-muted-foreground">{EXPLANATIONS[addAs]}</p>
        {term !== '' && (
          <SearchResults
            term={term}
            exclude={product.id}
            addLabel={SINGULAR[addAs].toLowerCase()}
            disabled={saving}
            isLinked={(productId) =>
              links.some((link) => link.type === addAs && link.product.id === productId)
            }
            onAdd={(item) =>
              change([
                ...links,
                {
                  type: addAs,
                  product: { id: item.id, name: item.name, sku: item.sku, status: item.status },
                  quantity: '1',
                  isRequired: false,
                },
              ])
            }
          />
        )}
      </section>

      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onDone} disabled={saving}>
          Cancel
        </Button>
        <Button onClick={() => void save()} disabled={saving}>
          {saving && <Spinner />}
          Save links
        </Button>
      </div>
    </div>
  );
}
