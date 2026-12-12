# Catalogue and inventory

Phase 4. What a business rents out, and how much of it there is.

## The universal engine

There is one product table for every kind of rental. Nothing about dresses, cars, or courts is a column: a category defines **attributes**, and products, assets, and resources carry values for them in a `jsonb` column that the API validates on every write. An integration test asserts the exact column list of `rental_products`, so a category-specific column cannot be added unnoticed.

| Concept                   | Table                 | Notes                                                                                                |
| ------------------------- | --------------------- | ---------------------------------------------------------------------------------------------------- |
| Category                  | `rental_categories`   | One level of subcategories. A subcategory inherits its parent's attributes.                          |
| Attribute definition      | `category_attributes` | Type (text, number, yes/no, date, choice, multiple choice), scope, required, options, min/max, unit. |
| Product                   | `rental_products`     | Belongs to a category; has an inventory model; `DRAFT` → `ACTIVE` → `ARCHIVED`.                      |
| Variant                   | `product_variants`    | Stocked separately (size M, white). Not available for bookable resources.                            |
| Bundle, accessory, add-on | `product_links`       | A product pointing at another, with a quantity. Bundles do not nest.                                 |

### Attribute scope

- **PRODUCT** — the same for every unit: make, model, surface type of a court type.
- **ASSET** — differs per physical item or per resource: plate number, mileage, floor area.
- **BOOKING** — asked when a booking is made: driver name. Definitions are stored now; they are used from Phase 6.

Validation is one pure function, `validateAttributeValues` in `@rentflow/validation`, shared by the API, the CSV importers, and the web forms. Unknown keys are refused, so a typo is never stored silently. An attribute's key, type, and scope cannot change after creation; deleting an attribute removes its stored values in the same transaction.

### Category templates

`GET /categories/templates` lists thirteen starting points (dress, car, motorcycle, sports court, sports facility, equipment, machinery, camera, venue, furniture, appliances, event equipment, construction tools). `POST /categories/from-template` creates an ordinary category with those attributes; the business can then change anything. Nothing in the engine depends on a template.

The same templates are the business types offered on the sign-up form (`GET /public/business-types`, names and descriptions only). A new business chooses at most one and gets that category and no others; a business that chooses none starts with no categories. How many more it may add from templates is its plan's business-type limit (see `docs/modules/saas.md`).

## Three inventory models

A product has exactly one, fixed once anything is stocked under it.

| Model        | Unit of stock                    | Table                                         | "Available" before bookings             |
| ------------ | -------------------------------- | --------------------------------------------- | --------------------------------------- |
| `SERIALIZED` | An individually tagged item      | `assets`                                      | Operational status is `AVAILABLE`       |
| `QUANTITY`   | A count per branch (and variant) | `inventory_balances`                          | `quantity_total − quantity_unavailable` |
| `RESOURCE`   | A place or thing booked by time  | `bookable_resources` (+ `resource_schedules`) | Status is `ACTIVE`                      |

Database triggers refuse an asset for a quantity product, a stock count for a court, and so on, and refuse a model change on a stocked product. The API checks first to give a clear message.

### Three separate facts about an asset

1. **Condition** (`NEW` … `DAMAGED`) — physical state. History in `asset_conditions`, append-only.
2. **Operational status** (`AVAILABLE`, `MAINTENANCE`, `DAMAGED`, `LOST`, `RETIRED`) — whether it can be put to work.
3. **Booking allocation** — whether it is reserved or out on rent for a period. This arrives with bookings in Phase 6 and lives in its own table.

So `RESERVED` and `RENTED` from the specification are not stored statuses: they will be derived from allocations. Recording damage does not by itself take an asset out of service; that is a deliberate second step.

Retiring is final. A retired asset keeps its history and cannot be changed.

### Counted stock

Every change (receive, count/adjust, hold back, return, write off, transfer) runs in one transaction that:

1. locks the balance row (`SELECT … FOR UPDATE`; the row is created at zero first if needed, with `ON CONFLICT DO NOTHING`),
2. checks the quantity against what is there,
3. updates the balance, and
4. writes an `inventory_movements` row.

A CHECK constraint (`0 ≤ unavailable ≤ total`) holds the rule in the database as well. Transfers lock the two branches' rows in a fixed order, so opposite transfers cannot deadlock. `inventory_movements` is append-only (trigger); a balance always equals the sum of its movements, which a test verifies.

A product with variants is stocked per variant; stock without a variant is refused for it, and variants cannot be added to a product that already has variant-less stock.

## Inventory dashboard

The Inventory page opens on a dashboard. `GET /inventory/dashboard` works out every figure from the records at the moment of asking; nothing is stored. It covers the branches the reader may work in.

- **Units** are rentable units: assets that are not retired, bookable resources that are not inactive, and counted stock. Each is in exactly one of three states. **Out of service** means an asset in maintenance, damaged or lost, a resource in maintenance, or counted units held back. **In use** means held by a booking for this moment or out with a customer on an active rental. **Free now** is the rest.
- **Replacement value** adds each unit's value: the asset's own replacement value, else its product's. Units with neither are counted and shown as "without a value".
- **Inventory overview** shows units added (assets registered, stock received, upward count corrections) and removed (assets retired, write-offs, downward corrections) per month in the business's time zone, for the last 3, 6 or 12 months. Transfers between branches are neither. Adding a bookable resource is not a stock movement, so resources are not in this chart.
- **Short of units** lists products with a third or less of their units free now.
- **Most booked** counts units on confirmed, handed-over or completed bookings made in the last 30 days. It is shown only to those who may read bookings.
- **Out of service** lists the five units most recently taken out of renting.

## Branches and restriction

Assets, balances, movements, and resources belong to a branch. A member restricted to branches sees and changes only those branches' records; anything else is reported as not found. Stock totals on products count only branches the member may see. Categories and products themselves are business-wide.

## Import and export

`GET /products/export`, `GET /assets/export` return CSV text; `POST /products/import`, `POST /assets/import` take CSV text (up to 1,000 rows, 900,000 characters).

- Import is **all or nothing**: every row is validated first, and with any error nothing is created. The response lists row, column, and message.
- Import creates; it never updates existing records.
- Attribute columns are named `attr:<key>`. Multiple-choice cells separate values with `;`.
- Exported cells that a spreadsheet would run as a formula (`=`, `+`, `-`, `@` first) are prefixed with an apostrophe.

Products are matched to categories by slug or name; assets to products by SKU, branches by code, variants by name.

## Permissions

`catalog.read`, `catalog.manage`, `inventory.read`, `inventory.manage`. Owners and administrators have all four; inventory managers have all four; branch managers can view the catalogue and manage inventory; rental managers, cashiers, and staff can view both; accountants have neither.

## Not built in this phase

- **Product images.** File storage (upload, signed URLs, virus and type checks) is built once in Phase 7 with documents; images use it then.
- **Barcode scanning and label sheets.** Barcodes are stored and searchable; the asset page shows a QR code of the asset tag. There is no scanner input mode or bulk label printing.
- **Booking-aware stock rules.** Removing or holding back units that are already booked for a period must be refused; that check is added with allocations in Phase 6. The same applies to deleting a resource.
- **Resource blocks** (closing a court for a date range). They share the exclusion constraint with bookings and arrive in Phase 6.
- **Maintenance schedules and work orders** — built in Phase 10; see [maintenance](maintenance.md).
- **Search indexes.** Lists use `ILIKE`; trigram indexes are added when volumes call for them.
- **In-transit transfers.** A transfer is immediate; there is no "sent, not yet received" state.
- **Updating by import.**
