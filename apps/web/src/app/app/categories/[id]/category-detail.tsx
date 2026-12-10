'use client';

import type { AttributeDefinition, CategoryDetail } from '@rentflow/types';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Dialog,
  EmptyState,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@rentflow/ui';
import { ListPlus, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ConfirmAction } from '@/components/catalog/confirm-action';
import {
  CATALOG_STATUS,
  DATA_TYPE_LABELS,
  SCOPE_LABELS,
  StatusBadge,
} from '@/components/catalog/labels';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { TextLink } from '@/components/text-link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useCategories, useCategory } from '@/lib/queries';
import { CategoryForm } from '../category-form';
import { useCategoryStatus } from '../use-category-status';
import { AttributeForm } from './attribute-form';

const PARENTS = [{ href: '/app/categories', label: 'Categories' }];

type AttributePanel = { mode: 'create' } | { mode: 'edit'; attribute: AttributeDefinition };

function attributeExtras(attribute: AttributeDefinition): string {
  const parts = [
    attribute.options.join(', '),
    attribute.unit && `Unit: ${attribute.unit}`,
    attribute.validation.min !== undefined && `Min ${attribute.validation.min}`,
    attribute.validation.max !== undefined && `Max ${attribute.validation.max}`,
    attribute.validation.maxLength !== undefined &&
      `Up to ${attribute.validation.maxLength} characters`,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : '—';
}

function AttributesTable({
  attributes,
  onEdit,
  onDelete,
}: {
  attributes: readonly AttributeDefinition[];
  /** Leave both out for a read-only table. */
  onEdit?: (attribute: AttributeDefinition) => void;
  onDelete?: (attribute: AttributeDefinition) => void;
}) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Label</TableHead>
          <TableHead>Key</TableHead>
          <TableHead>Type</TableHead>
          <TableHead>Recorded on</TableHead>
          <TableHead>Required</TableHead>
          <TableHead>Options and limits</TableHead>
          {onEdit && onDelete && <TableHead className="text-right">Actions</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {attributes.map((attribute) => (
          <TableRow key={attribute.id}>
            <TableCell className="font-medium">{attribute.label}</TableCell>
            <TableCell>
              <code className="text-xs">{attribute.key}</code>
            </TableCell>
            <TableCell className="whitespace-nowrap">
              {DATA_TYPE_LABELS[attribute.dataType]}
            </TableCell>
            <TableCell className="whitespace-nowrap">{SCOPE_LABELS[attribute.scope]}</TableCell>
            <TableCell>
              {attribute.isRequired ? <Badge variant="info">Required</Badge> : 'Optional'}
            </TableCell>
            <TableCell className="max-w-xs text-muted-foreground">
              {attributeExtras(attribute)}
            </TableCell>
            {onEdit && onDelete && (
              <TableCell>
                <span className="flex justify-end gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Edit ${attribute.label}`}
                    onClick={() => onEdit(attribute)}
                  >
                    Edit
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-destructive"
                    aria-label={`Delete ${attribute.label}`}
                    onClick={() => onDelete(attribute)}
                  >
                    Delete
                  </Button>
                </span>
              </TableCell>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function CategoryView({ category }: { category: CategoryDetail }) {
  const { can } = useAuth();
  const router = useRouter();
  const canManage = can('catalog.manage');
  const categories = useCategories();
  const status = useCategoryStatus();
  const [panel, setPanel] = useState<AttributePanel | null>(null);
  const [deletingAttribute, setDeletingAttribute] = useState<AttributeDefinition | null>(null);
  const [deleting, setDeleting] = useState<CategoryDetail | null>(null);
  const archived = category.status === 'ARCHIVED';

  return (
    <>
      <PageHeader
        parents={PARENTS}
        title={category.name}
        description={category.parent ? `Subcategory of ${category.parent.name}` : undefined}
        badge={<StatusBadge map={CATALOG_STATUS} status={category.status} />}
        actions={
          canManage && (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                disabled={status.isPending}
                onClick={() =>
                  status.mutate({ category, status: archived ? 'ACTIVE' : 'ARCHIVED' })
                }
              >
                {status.isPending && <Spinner />}
                {archived ? 'Restore' : 'Archive'}
              </Button>
              <Button
                variant="outline"
                className="text-destructive"
                onClick={() => setDeleting(category)}
              >
                Delete
              </Button>
            </div>
          )
        }
      />

      <Card>
        <CardHeader>
          <CardTitle>Details</CardTitle>
          <CardDescription>
            {category.productCount} {category.productCount === 1 ? 'product' : 'products'} directly
            in this category.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {categories.isPending ? (
            <RowsSkeleton label="Loading the category form" />
          ) : (
            <CategoryForm
              category={category}
              // Without the full list the parent select still offers the current parent.
              categories={categories.data ?? []}
              readOnly={!canManage}
            />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <CardTitle>Attributes</CardTitle>
            <CardDescription>
              The details recorded for products, items, and bookings in this category.
            </CardDescription>
          </div>
          {canManage && (
            <Button variant="outline" size="sm" onClick={() => setPanel({ mode: 'create' })}>
              <Plus aria-hidden="true" />
              Add attribute
            </Button>
          )}
        </CardHeader>
        {category.attributes.length === 0 ? (
          <EmptyState
            icon={<ListPlus />}
            title="No attributes yet"
            description="Add the details that matter for this category, such as size, plate number, or capacity."
          />
        ) : (
          <AttributesTable
            attributes={category.attributes}
            onEdit={canManage ? (attribute) => setPanel({ mode: 'edit', attribute }) : undefined}
            onDelete={canManage ? setDeletingAttribute : undefined}
          />
        )}
      </Card>

      {category.parent && (
        <Card>
          <CardHeader>
            <CardTitle>Inherited attributes</CardTitle>
            <CardDescription>
              Defined on{' '}
              <TextLink href={`/app/categories/${category.parent.id}`}>
                {category.parent.name}
              </TextLink>{' '}
              and applying here too. Change them there.
            </CardDescription>
          </CardHeader>
          {category.inheritedAttributes.length === 0 ? (
            <p className="px-5 pb-5 text-sm text-muted-foreground">
              The parent category has no attributes.
            </p>
          ) : (
            <AttributesTable attributes={category.inheritedAttributes} />
          )}
        </Card>
      )}

      <Dialog
        open={panel !== null}
        onClose={() => setPanel(null)}
        size="lg"
        title={panel?.mode === 'edit' ? `Edit ${panel.attribute.label}` : 'Add attribute'}
      >
        {panel && (
          <AttributeForm
            category={category}
            attribute={panel.mode === 'edit' ? panel.attribute : undefined}
            onDone={() => setPanel(null)}
          />
        )}
      </Dialog>
      <ConfirmAction
        target={deletingAttribute}
        onClose={() => setDeletingAttribute(null)}
        title="Delete this attribute?"
        description={(attribute) =>
          `${attribute.label} will be removed from this category, and every value stored for it on products, items, and resources is removed with it. This cannot be undone.`
        }
        confirmLabel="Delete attribute and its values"
        action={(attribute) => api.categories.attributes.remove(category.id, attribute.id)}
        success={(attribute) => ({ title: 'Attribute deleted', description: attribute.label })}
      />
      <ConfirmAction
        target={deleting}
        onClose={() => setDeleting(null)}
        title="Delete this category?"
        description={(target) =>
          `${target.name} and its attributes will be deleted. A category that still has products or subcategories cannot be deleted; archive it instead.`
        }
        confirmLabel="Delete category"
        action={(target) => api.categories.remove(target.id)}
        success={(target) => ({ title: 'Category deleted', description: target.name })}
        onSuccess={() => router.push('/app/categories')}
      />
    </>
  );
}

function CategoryLoader({ id }: { id: string }) {
  const category = useCategory(id);
  // Data from an earlier load stays on screen if a background refresh fails.
  if (category.data) return <CategoryView key={category.data.id} category={category.data} />;
  return (
    <>
      <PageHeader parents={PARENTS} title="Category" />
      <Card>
        {category.isPending ? (
          <RowsSkeleton label="Loading the category" rows={8} />
        ) : (
          <ErrorState
            subject="this category"
            error={category.error}
            onRetry={() => void category.refetch()}
            retrying={category.isFetching}
          />
        )}
      </Card>
    </>
  );
}

export function CategoryDetailPage({ id }: { id: string }) {
  return (
    <RequirePermission permission="catalog.read">
      <CategoryLoader id={id} />
    </RequirePermission>
  );
}
