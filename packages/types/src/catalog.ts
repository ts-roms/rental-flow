export type InventoryModel = 'SERIALIZED' | 'QUANTITY' | 'RESOURCE';
export const INVENTORY_MODELS: readonly InventoryModel[] = ['SERIALIZED', 'QUANTITY', 'RESOURCE'];

export const INVENTORY_MODEL_LABELS: Record<InventoryModel, string> = {
  SERIALIZED: 'Individually tracked items',
  QUANTITY: 'Counted stock',
  RESOURCE: 'Bookable by time',
};

export type CatalogStatus = 'ACTIVE' | 'ARCHIVED';
export type ProductStatus = 'DRAFT' | 'ACTIVE' | 'ARCHIVED';

// --- Category attributes ------------------------------------------------------

export type AttributeDataType = 'TEXT' | 'NUMBER' | 'BOOLEAN' | 'DATE' | 'SELECT' | 'MULTI_SELECT';
export const ATTRIBUTE_DATA_TYPES: readonly AttributeDataType[] = [
  'TEXT',
  'NUMBER',
  'BOOLEAN',
  'DATE',
  'SELECT',
  'MULTI_SELECT',
];

/**
 * PRODUCT: the same for every unit (make, model). ASSET: differs per physical
 * item or resource (plate number, court surface). BOOKING: asked when a
 * booking is made; stored now, used from the booking phase.
 */
export type AttributeScope = 'PRODUCT' | 'ASSET' | 'BOOKING';
export const ATTRIBUTE_SCOPES: readonly AttributeScope[] = ['PRODUCT', 'ASSET', 'BOOKING'];

export interface AttributeValidation {
  /** NUMBER: smallest and largest value. */
  min?: number;
  max?: number;
  /** TEXT: longest value. */
  maxLength?: number;
}

export interface AttributeDefinition {
  id: string;
  /** Machine name, unique within a category: lower case, digits, underscores. */
  key: string;
  label: string;
  dataType: AttributeDataType;
  scope: AttributeScope;
  isRequired: boolean;
  /** Choices for SELECT and MULTI_SELECT. */
  options: string[];
  validation: AttributeValidation;
  unit: string;
  helpText: string;
  sortOrder: number;
}

/** TEXT/SELECT/DATE → string, NUMBER → number, BOOLEAN → boolean, MULTI_SELECT → string[]. */
export type AttributeValue = string | number | boolean | string[];
export type AttributeValues = Record<string, AttributeValue>;

// --- Categories -----------------------------------------------------------------

export interface CategorySettings {
  /** Items must be inspected at check-out and check-in. */
  inspectionRequired: boolean;
  /** Documents a customer must present, for example "Driver's licence". */
  requiredDocuments: string[];
}

export interface CategoryInfo {
  id: string;
  /** Null for a top-level category. Subcategories go one level deep. */
  parentId: string | null;
  slug: string;
  name: string;
  description: string;
  inventoryModel: InventoryModel;
  status: CatalogStatus;
  settings: CategorySettings;
  sortOrder: number;
  /** Products directly in this category. */
  productCount: number;
  /** Attributes defined on this category itself. */
  attributeCount: number;
}

export interface CategoryDetail extends CategoryInfo {
  parent: { id: string; name: string } | null;
  /** Defined on this category. */
  attributes: AttributeDefinition[];
  /** Defined on the parent and applying here too. Edited on the parent. */
  inheritedAttributes: AttributeDefinition[];
}

/** A ready-made category a business can add in one step. */
export interface CategoryTemplateInfo {
  key: string;
  name: string;
  description: string;
  inventoryModel: InventoryModel;
  attributes: { label: string; dataType: AttributeDataType; scope: AttributeScope }[];
}

/** How many business types (categories from a template) a business has and may have. */
/** How many main categories a business has, of how many it may have. Subcategories are not counted. */
export interface BusinessTypeAllowance {
  used: number;
  /** What the business may have: the plan's own plus bought extras. Null means unlimited. */
  limit: number | null;
  /** The part of the limit that comes with the plan. Null means unlimited. */
  included: number | null;
  /** Extra categories bought on top of the plan's. */
  extras: number;
  /**
   * What one extra category costs for one billing period of this subscription,
   * before tax. Null when extras are not sold (or not needed: unlimited plan,
   * on-premises licence).
   */
  extraPrice: string | null;
  interval: 'MONTHLY' | 'ANNUAL';
  currency: string;
}

/** A kind of rental business a new business can pick at sign-up; each sets up one category. */
export interface BusinessTypeInfo {
  key: string;
  name: string;
  description: string;
}

// --- Products ---------------------------------------------------------------------

export interface VariantInfo {
  id: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  isActive: boolean;
  sortOrder: number;
}

export type ProductLinkType = 'BUNDLE_COMPONENT' | 'ACCESSORY' | 'ADD_ON';
export const PRODUCT_LINK_TYPES: readonly ProductLinkType[] = [
  'BUNDLE_COMPONENT',
  'ACCESSORY',
  'ADD_ON',
];

export interface ProductLinkInfo {
  type: ProductLinkType;
  linkedProduct: { id: string; name: string; sku: string | null; status: ProductStatus };
  quantity: number;
  isRequired: boolean;
}

/** What a product has to rent, summed over the branches the caller can see. */
export interface ProductStock {
  /** SERIALIZED: assets not retired. QUANTITY: units held. RESOURCE: resources not inactive. */
  total: number;
  /** Of those, how many are fit to rent right now, before any bookings. */
  available: number;
}

export interface ProductSummary {
  id: string;
  slug: string;
  sku: string | null;
  name: string;
  status: ProductStatus;
  inventoryModel: InventoryModel;
  category: { id: string; name: string };
  /** Decimal string, or null when not set. */
  replacementValue: string | null;
  stock: ProductStock;
  variantCount: number;
  updatedAt: string;
}

export interface ProductDetail extends ProductSummary {
  description: string;
  attributes: AttributeValues;
  /** PRODUCT-scope definitions that apply, including inherited ones. */
  attributeDefinitions: AttributeDefinition[];
  /** ASSET-scope definitions that the product's assets or resources carry. */
  assetAttributeDefinitions: AttributeDefinition[];
  variants: VariantInfo[];
  links: ProductLinkInfo[];
}

// --- Serialized assets --------------------------------------------------------------

export type AssetCondition = 'NEW' | 'EXCELLENT' | 'GOOD' | 'FAIR' | 'POOR' | 'DAMAGED';
export const ASSET_CONDITIONS: readonly AssetCondition[] = [
  'NEW',
  'EXCELLENT',
  'GOOD',
  'FAIR',
  'POOR',
  'DAMAGED',
];

/**
 * Whether an item can be put to work. Reserved and rented are not statuses:
 * they follow from bookings and are reported separately once bookings exist.
 */
export type AssetOperationalStatus = 'AVAILABLE' | 'MAINTENANCE' | 'DAMAGED' | 'LOST' | 'RETIRED';
export const ASSET_OPERATIONAL_STATUSES: readonly AssetOperationalStatus[] = [
  'AVAILABLE',
  'MAINTENANCE',
  'DAMAGED',
  'LOST',
  'RETIRED',
];

export interface AssetInfo {
  id: string;
  assetTag: string;
  serialNumber: string | null;
  barcode: string | null;
  product: { id: string; name: string };
  variant: { id: string; name: string } | null;
  branch: { id: string; name: string };
  condition: AssetCondition;
  operationalStatus: AssetOperationalStatus;
  updatedAt: string;
}

export interface AssetConditionEntry {
  condition: AssetCondition;
  notes: string;
  recordedBy: string | null;
  recordedAt: string;
}

export interface AssetDetail extends AssetInfo {
  attributes: AttributeValues;
  attributeDefinitions: AttributeDefinition[];
  /** "YYYY-MM-DD" */
  purchaseDate: string | null;
  purchaseCost: string | null;
  /** The asset's own value, or null to use the product's. */
  replacementValue: string | null;
  notes: string;
  retiredAt: string | null;
  retirementReason: string | null;
  conditionHistory: AssetConditionEntry[];
  /** The twenty most recent movements. */
  movements: MovementInfo[];
}

// --- Quantity stock -------------------------------------------------------------------

export interface BalanceInfo {
  id: string;
  product: { id: string; name: string; sku: string | null };
  variant: { id: string; name: string } | null;
  branch: { id: string; name: string };
  quantityTotal: number;
  /** Held back from renting. */
  quantityUnavailable: number;
  /** quantityTotal − quantityUnavailable, before any bookings. */
  quantityRentable: number;
}

export type InventoryMovementType =
  | 'RECEIPT'
  | 'ADJUSTMENT'
  | 'WRITE_OFF'
  | 'TRANSFER_OUT'
  | 'TRANSFER_IN'
  | 'MARK_UNAVAILABLE'
  | 'MARK_AVAILABLE'
  | 'ASSET_REGISTERED'
  | 'ASSET_STATUS_CHANGED'
  | 'ASSET_RETIRED';

export const INVENTORY_MOVEMENT_TYPES: readonly InventoryMovementType[] = [
  'RECEIPT',
  'ADJUSTMENT',
  'WRITE_OFF',
  'TRANSFER_OUT',
  'TRANSFER_IN',
  'MARK_UNAVAILABLE',
  'MARK_AVAILABLE',
  'ASSET_REGISTERED',
  'ASSET_STATUS_CHANGED',
  'ASSET_RETIRED',
];

export interface MovementInfo {
  id: string;
  type: InventoryMovementType;
  product: { id: string; name: string };
  variant: { id: string; name: string } | null;
  asset: { id: string; assetTag: string } | null;
  branch: { id: string; name: string };
  quantityDelta: number;
  unavailableDelta: number;
  reason: string;
  performedBy: string | null;
  createdAt: string;
}

/** Units of the inventory, split by what can be done with them right now. */
export interface InventoryUnitCounts {
  /** Units that can be rented: retired assets and inactive resources are left out. */
  units: number;
  /** Free to hand over now. */
  available: number;
  /** Held by a booking for this moment, or out with a customer. */
  inUse: number;
  /** In maintenance, damaged, lost, or held back from renting. */
  outOfService: number;
}

/** Every figure on the inventory dashboard, for the branches the reader may see. */
export interface InventoryDashboard {
  currency: string;
  timezone: string;
  generatedAt: string;
  totals: InventoryUnitCounts & {
    /** Products that are not archived. */
    products: number;
    /** Active branches. */
    branches: number;
    /** What it would cost to replace every unit that has a replacement value. */
    value: string;
    /** Units with no replacement value, on the unit or its product. */
    unvalued: number;
  };
  /**
   * Units that joined and left the inventory, month by month, oldest first.
   * Transfers between branches are neither. Bookable resources are not counted:
   * adding one is not recorded as a stock movement.
   */
  movement: { month: string; added: number; removed: number }[];
  byCategory: { id: string; name: string; units: number }[];
  byBranch: ({ id: string; name: string } & InventoryUnitCounts)[];
  /** Most-booked products of the last `topProductDays` days. Null without bookings.read. */
  topProducts: { id: string; name: string; booked: number; units: number }[] | null;
  topProductDays: number;
  /** Products with a third or less of their units free now, tightest first. */
  lowAvailability: {
    total: number;
    items: { id: string; name: string; sku: string | null; units: number; available: number }[];
  };
  /** Units most recently taken out of service. */
  outOfService: {
    kind: 'ASSET' | 'RESOURCE';
    id: string;
    label: string;
    productName: string;
    branchName: string;
    status: 'MAINTENANCE' | 'DAMAGED' | 'LOST';
    since: string;
  }[];
  recentMovements: MovementInfo[];
}

// --- Bookable resources ---------------------------------------------------------------

export type ResourceStatus = 'ACTIVE' | 'MAINTENANCE' | 'INACTIVE';
export const RESOURCE_STATUSES: readonly ResourceStatus[] = ['ACTIVE', 'MAINTENANCE', 'INACTIVE'];

/** A weekly window in the branch's local time. */
export interface ScheduleWindow {
  /** 0 = Monday … 6 = Sunday. */
  dayOfWeek: number;
  /** 24-hour "HH:MM". "24:00" means the end of the day. */
  opens: string;
  closes: string;
  slotMinutes: number;
}

export interface ResourceInfo {
  id: string;
  code: string;
  name: string;
  product: { id: string; name: string };
  branch: { id: string; name: string };
  capacity: number;
  status: ResourceStatus;
}

export interface ResourceDetail extends ResourceInfo {
  attributes: AttributeValues;
  attributeDefinitions: AttributeDefinition[];
  notes: string;
  /** Empty means the resource follows the business hours. */
  schedule: ScheduleWindow[];
}

// --- Import ----------------------------------------------------------------------------

export interface ImportRowError {
  /** Row number in the file, counting the header as row 1. */
  row: number;
  column: string | null;
  message: string;
}

/** An import is all or nothing: with any error, nothing is created. */
export interface ImportResult {
  created: number;
  errors: ImportRowError[];
}

export const CatalogErrorCodes = {
  /** The record is referenced by others and cannot be deleted or changed this way. */
  IN_USE: 'IN_USE',
  IMPORT_INVALID: 'IMPORT_INVALID',
} as const;
