'use client';

import {
  PRODUCT_LINK_TYPES,
  type ProductDetail,
  type ProductLinkInfo,
  type ProductLinkType,
} from '@rentflow/types';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Dialog,
} from '@rentflow/ui';
import { useState } from 'react';
import { Link2 } from 'lucide-react';
import { CardIconTile } from '@/components/icon-card-header';
import { LINK_TYPE_LABELS, PRODUCT_STATUS, StatusBadge } from '@/components/catalog/labels';
import { TextLink } from '@/components/text-link';
import { LinksEditor } from './links-editor';

function LinkGroup({ type, links }: { type: ProductLinkType; links: readonly ProductLinkInfo[] }) {
  if (links.length === 0) return null;
  return (
    <div className="flex flex-col gap-1">
      <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {LINK_TYPE_LABELS[type]}
      </h3>
      <ul className="divide-y divide-border text-sm">
        {links.map((link) => (
          <li
            key={link.linkedProduct.id}
            className="flex flex-wrap items-center justify-between gap-3 py-2"
          >
            <span className="flex flex-wrap items-center gap-2">
              <TextLink href={`/app/products/${link.linkedProduct.id}`}>
                {link.linkedProduct.name}
              </TextLink>
              {link.linkedProduct.status !== 'ACTIVE' && (
                <StatusBadge map={PRODUCT_STATUS} status={link.linkedProduct.status} />
              )}
            </span>
            <span className="flex items-center gap-2 text-muted-foreground">
              × {link.quantity.toLocaleString()}
              {link.isRequired ? <Badge variant="info">Required</Badge> : <Badge>Optional</Badge>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** What goes with a product: the parts of a bundle, its accessories, and optional extras. */
export function LinksCard({ product, canManage }: { product: ProductDetail; canManage: boolean }) {
  const [editing, setEditing] = useState(false);

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start gap-3 space-y-0">
        <CardIconTile icon={Link2} />
        <div className="flex min-w-48 flex-1 flex-col gap-0.5">
          <CardTitle className="text-base leading-tight">
            Bundle, accessories, and add-ons
          </CardTitle>
          <CardDescription>Other products that go with this one.</CardDescription>
        </div>
        {canManage && (
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
            Edit links
          </Button>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {product.links.length === 0 ? (
          <p className="text-sm text-muted-foreground">No products are linked.</p>
        ) : (
          PRODUCT_LINK_TYPES.map((type) => (
            <LinkGroup
              key={type}
              type={type}
              links={product.links.filter((link) => link.type === type)}
            />
          ))
        )}
        {product.links.some((link) => link.linkedProduct.status === 'ARCHIVED') && (
          <Alert variant="warning">
            An archived product is linked here. Restore it or remove the link.
          </Alert>
        )}
      </CardContent>

      <Dialog
        open={editing}
        onClose={() => setEditing(false)}
        size="lg"
        title="Edit linked products"
        description={`What goes with ${product.name}. Saving replaces the whole list.`}
      >
        {editing && <LinksEditor product={product} onDone={() => setEditing(false)} />}
      </Dialog>
    </Card>
  );
}
