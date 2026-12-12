import type {
  AssetCondition,
  AssetOperationalStatus,
  AttributeDataType,
  AttributeScope,
  CatalogStatus,
  InventoryModel,
  InventoryMovementType,
  ProductLinkType,
  ProductStatus,
  ResourceStatus,
} from '@rentflow/types';
import { Badge, type BadgeProps } from '@rentflow/ui';
import { CalendarClock, Layers, ScanBarcode, type LucideIcon } from 'lucide-react';

/** The icon each way of tracking stock wears. */
export const INVENTORY_MODEL_ICONS: Record<InventoryModel, LucideIcon> = {
  SERIALIZED: ScanBarcode,
  QUANTITY: Layers,
  RESOURCE: CalendarClock,
};

type Variant = NonNullable<BadgeProps['variant']>;
type BadgeMap<T extends string> = Record<T, { label: string; variant: Variant }>;

export const CATALOG_STATUS: BadgeMap<CatalogStatus> = {
  ACTIVE: { label: 'Active', variant: 'success' },
  ARCHIVED: { label: 'Archived', variant: 'neutral' },
};

export const PRODUCT_STATUS: BadgeMap<ProductStatus> = {
  DRAFT: { label: 'Draft', variant: 'warning' },
  ACTIVE: { label: 'Active', variant: 'success' },
  ARCHIVED: { label: 'Archived', variant: 'neutral' },
};

export const ASSET_STATUS: BadgeMap<AssetOperationalStatus> = {
  AVAILABLE: { label: 'Available', variant: 'success' },
  MAINTENANCE: { label: 'In maintenance', variant: 'warning' },
  DAMAGED: { label: 'Damaged', variant: 'danger' },
  LOST: { label: 'Lost', variant: 'danger' },
  RETIRED: { label: 'Retired', variant: 'neutral' },
};

export const RESOURCE_STATUS: BadgeMap<ResourceStatus> = {
  ACTIVE: { label: 'Active', variant: 'success' },
  MAINTENANCE: { label: 'In maintenance', variant: 'warning' },
  INACTIVE: { label: 'Inactive', variant: 'neutral' },
};

export const CONDITION_LABELS: Record<AssetCondition, string> = {
  NEW: 'New',
  EXCELLENT: 'Excellent',
  GOOD: 'Good',
  FAIR: 'Fair',
  POOR: 'Poor',
  DAMAGED: 'Damaged',
};

export const MOVEMENT_LABELS: Record<InventoryMovementType, string> = {
  RECEIPT: 'Stock received',
  ADJUSTMENT: 'Count adjustment',
  WRITE_OFF: 'Written off',
  TRANSFER_OUT: 'Transferred out',
  TRANSFER_IN: 'Transferred in',
  MARK_UNAVAILABLE: 'Held back',
  MARK_AVAILABLE: 'Returned to renting',
  ASSET_REGISTERED: 'Asset registered',
  ASSET_STATUS_CHANGED: 'Asset status changed',
  ASSET_RETIRED: 'Asset retired',
};

export const DATA_TYPE_LABELS: Record<AttributeDataType, string> = {
  TEXT: 'Text',
  NUMBER: 'Number',
  BOOLEAN: 'Yes / no',
  DATE: 'Date',
  SELECT: 'One choice',
  MULTI_SELECT: 'Several choices',
};

export const SCOPE_LABELS: Record<AttributeScope, string> = {
  PRODUCT: 'Product',
  ASSET: 'Each item or resource',
  BOOKING: 'Booking',
};

export const LINK_TYPE_LABELS: Record<ProductLinkType, string> = {
  BUNDLE_COMPONENT: 'Bundle components',
  ACCESSORY: 'Accessories',
  ADD_ON: 'Add-ons',
};

/** A status badge for any of the maps above. */
export function StatusBadge<T extends string>({ map, status }: { map: BadgeMap<T>; status: T }) {
  const { label, variant } = map[status];
  return <Badge variant={variant}>{label}</Badge>;
}
