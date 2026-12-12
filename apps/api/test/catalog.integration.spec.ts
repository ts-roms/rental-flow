import type {
  AssetDetail,
  BalanceInfo,
  BranchInfo,
  CategoryDetail,
  ImportResult,
  MovementInfo,
  ProductDetail,
  ProductSummary,
  ResourceDetail,
} from '@rentflow/types';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Browser, bootTestApp, inviteAndAccept, type TestApp } from './harness.js';

let sequence = 0;
/** A value unique within this run, for tags, SKUs, and codes. */
const unique = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(sequence += 1)}`;

describe('Catalogue and inventory', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await bootTestApp();
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await t.resetRateLimits();
  });

  /** A fresh business with two branches and its signed-in owner. */
  async function business(name: string) {
    const owner = new Browser(t);
    await owner.register(name);
    const tenantId = owner.context!.tenant!.id;
    // Room for a second branch whatever the default plan allows.
    await t.platform.subscription.update({ where: { tenantId }, data: { extraBranches: 5 } });
    const second = await owner.post('/branches', { code: 'NORTH', name: 'North branch' });
    expect(second.status).toBe(201);
    const branches: BranchInfo[] = (await owner.get('/branches').expect(200)).body.data;
    const main = branches.find((branch) => branch.isDefault)!;
    const north = branches.find((branch) => branch.code === 'NORTH')!;
    return { owner, tenantId, main, north };
  }

  async function category(
    owner: Browser,
    name: string,
    inventoryModel: 'SERIALIZED' | 'QUANTITY' | 'RESOURCE',
    extra: object = {},
  ): Promise<CategoryDetail> {
    const response = await owner.post('/categories', { name, inventoryModel, ...extra });
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    return response.body.data;
  }

  async function attribute(
    owner: Browser,
    categoryId: string,
    body: object,
  ): Promise<CategoryDetail> {
    const response = await owner.post(`/categories/${categoryId}/attributes`, body);
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    return response.body.data;
  }

  async function product(
    owner: Browser,
    categoryId: string,
    inventoryModel: 'SERIALIZED' | 'QUANTITY' | 'RESOURCE',
    extra: object = {},
  ): Promise<ProductDetail> {
    const response = await owner.post('/products', {
      categoryId,
      name: unique('Product'),
      sku: unique('SKU'),
      inventoryModel,
      ...extra,
    });
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    return response.body.data;
  }

  const detailsOf = (response: {
    body: { error?: { details?: { path: string; message: string }[] } };
  }) => Object.fromEntries((response.body.error?.details ?? []).map((d) => [d.path, d.message]));

  // -------------------------------------------------------------------------
  describe('categories and attributes', () => {
    it('creates a category from a template with its attributes', async () => {
      const { owner } = await business('Template Rentals');
      const templates = (await owner.get('/categories/templates').expect(200)).body.data as {
        key: string;
      }[];
      expect(templates.map((template) => template.key)).toEqual(
        expect.arrayContaining([
          'dress',
          'car',
          'sports-court',
          'equipment',
          'venue',
          'property',
          'furniture',
        ]),
      );

      const created = await owner.post('/categories/from-template', { templateKey: 'car' });
      expect(created.status).toBe(201);
      const car: CategoryDetail = created.body.data;
      expect(car.inventoryModel).toBe('SERIALIZED');
      expect(car.settings.requiredDocuments).toContain("Driver's licence");
      const plate = car.attributes.find((a) => a.key === 'plate_number')!;
      expect(plate).toMatchObject({ scope: 'ASSET', isRequired: true, dataType: 'TEXT' });
      expect(car.attributes.find((a) => a.key === 'transmission')!.options).toEqual([
        'Automatic',
        'Manual',
      ]);

      // Houses and rooms: each one a unit of its own, inspected at move-in and move-out.
      const made = await owner.post('/categories/from-template', { templateKey: 'property' });
      expect(made.status, JSON.stringify(made.body)).toBe(201);
      const property: CategoryDetail = made.body.data;
      expect(property).toMatchObject({ name: 'Houses and rooms', inventoryModel: 'SERIALIZED' });
      expect(property.settings.inspectionRequired).toBe(true);
      expect(property.attributes.find((a) => a.key === 'property_type')).toMatchObject({
        scope: 'PRODUCT',
        isRequired: true,
        dataType: 'SELECT',
      });
      expect(property.attributes.find((a) => a.key === 'property_type')!.options).toContain('Room');
      expect(property.attributes.find((a) => a.key === 'unit_or_room_number')!.scope).toBe('ASSET');
      expect(property.attributes.find((a) => a.key === 'occupants')!.scope).toBe('BOOKING');

      // Adding it twice gives a second, independent category with its own slug.
      const again: CategoryDetail = (
        await owner.post('/categories/from-template', { templateKey: 'car' })
      ).body.data;
      expect(again.slug).not.toBe(car.slug);
      expect((await owner.post('/categories/from-template', { templateKey: 'nope' })).status).toBe(
        422,
      );
    });

    it('limits main categories by plan, however they are made, and leaves subcategories free', async () => {
      const owner = new Browser(t);
      await owner.register('Limited Types Rentals');
      const tenantId = owner.context!.tenant!.id;
      const usePlan = async (key: string) => {
        const plan = await t.platform.subscriptionPlan.findFirstOrThrow({ where: { key } });
        await t.platform.subscription.update({ where: { tenantId }, data: { planId: plan.id } });
      };
      const allowance = async () =>
        (await owner.get('/categories/business-type-allowance')).body.data;
      const blank = (name: string, extra: object = {}) =>
        owner.post('/categories', { name, inventoryModel: 'SERIALIZED', ...extra });

      // Starter allows one main category.
      await usePlan('STARTER');
      expect(await allowance()).toMatchObject({ used: 0, limit: 1, included: 1, extras: 0 });
      const gowns = await owner.post('/categories/from-template', { templateKey: 'dress' });
      expect(gowns.status).toBe(201);
      // A second is refused, from a template or written by hand.
      for (const refused of [
        await owner.post('/categories/from-template', { templateKey: 'car' }),
        await blank('Our own category'),
      ]) {
        expect(refused.status).toBe(409);
        expect(refused.body.error.code).toBe('PLAN_LIMIT_REACHED');
        expect(refused.body.error.message).toContain('1 main category');
      }
      expect(await allowance()).toMatchObject({ used: 1, limit: 1 });

      // Subcategories are free.
      const wedding = await blank('Wedding gowns', { parentId: gowns.body.data.id });
      expect(wedding.status).toBe(201);
      expect((await blank('Evening gowns', { parentId: gowns.body.data.id })).status).toBe(201);
      expect(await allowance()).toMatchObject({ used: 1, limit: 1 });
      // ...but one cannot be promoted into a second main category.
      const promoted = await owner.put(`/categories/${wedding.body.data.id}`, {
        ...wedding.body.data,
        parentId: null,
      });
      expect(promoted.status, JSON.stringify(promoted.body)).toBe(409);

      // An archived main category gives its place up, and cannot come back once it is taken.
      const archive = (id: string, status: string) =>
        owner.patch(`/categories/${id}/status`, { status });
      const own = async () => {
        const made = await blank('Costumes');
        expect(made.status, JSON.stringify(made.body)).toBe(201);
        return made.body.data.id as string;
      };
      await usePlan('BASIC');
      const costumes = await own();
      expect(await allowance()).toMatchObject({ used: 2, limit: 2 });
      expect((await archive(costumes, 'ARCHIVED')).status).toBe(200);
      expect(await allowance()).toMatchObject({ used: 1, limit: 2 });

      // Two requests at once cannot both take the last place.
      const racing = await Promise.all([
        owner.post('/categories/from-template', { templateKey: 'car' }),
        blank('Venues of ours'),
      ]);
      expect(racing.map((response) => response.status).sort()).toEqual([201, 409]);
      expect(await allowance()).toMatchObject({ used: 2, limit: 2 });
      const restored = await archive(costumes, 'ACTIVE');
      expect(restored.status).toBe(409);
      expect(restored.body.error.code).toBe('PLAN_LIMIT_REACHED');

      // Enterprise has no limit, and nothing to sell on top of it.
      await usePlan('ENTERPRISE');
      expect((await archive(costumes, 'ACTIVE')).status).toBe(200);
      expect(
        (await owner.post('/categories/from-template', { templateKey: 'camera' })).status,
      ).toBe(201);
      expect(await allowance()).toMatchObject({
        used: 4,
        limit: null,
        included: null,
        extraPrice: null,
      });
    });

    it('allows one level of subcategories, which inherit the parent attributes', async () => {
      const { owner, tenantId } = await business('Tree Rentals');
      const parent = await category(owner, 'Vehicles', 'SERIALIZED');
      await attribute(owner, parent.id, {
        label: 'Make',
        dataType: 'TEXT',
        scope: 'PRODUCT',
        isRequired: true,
      });
      const child = await category(owner, 'Vans', 'SERIALIZED', { parentId: parent.id });
      const withOwn = await attribute(owner, child.id, {
        label: 'Seats',
        dataType: 'NUMBER',
        scope: 'PRODUCT',
      });
      expect(withOwn.inheritedAttributes.map((a) => a.key)).toEqual(['make']);
      expect(withOwn.attributes.map((a) => a.key)).toEqual(['seats']);

      const grandchild = await owner.post('/categories', {
        name: 'Minivans',
        inventoryModel: 'SERIALIZED',
        parentId: child.id,
      });
      expect(grandchild.status).toBe(422);
      expect(detailsOf(grandchild).parentId).toMatch(/subcategor/);

      // A parent cannot be moved under another category while it has children.
      const other = await category(owner, 'Other', 'SERIALIZED');
      const moved = await owner.put(`/categories/${parent.id}`, {
        name: 'Vehicles',
        inventoryModel: 'SERIALIZED',
        parentId: other.id,
      });
      expect(moved.status).toBe(422);

      // The same key cannot exist on both a parent and its subcategory.
      const clashDown = await owner.post(`/categories/${child.id}/attributes`, {
        label: 'Make',
        dataType: 'TEXT',
        scope: 'PRODUCT',
      });
      expect(clashDown.status).toBe(422);
      const clashUp = await owner.post(`/categories/${parent.id}/attributes`, {
        label: 'Seats',
        dataType: 'NUMBER',
        scope: 'PRODUCT',
      });
      expect(clashUp.status).toBe(422);

      // The database holds the single-level rule even if the application forgot.
      await expect(
        t.platform.rentalCategory.create({
          data: { tenantId, parentId: child.id, slug: unique('deep'), name: 'Too deep' },
        }),
      ).rejects.toThrow();
    });

    it('fixes the key, type, and scope of an attribute', async () => {
      const { owner } = await business('Attribute Rentals');
      const cat = await category(owner, 'Tools', 'SERIALIZED');
      const created = await attribute(owner, cat.id, {
        label: 'Power source',
        dataType: 'SELECT',
        scope: 'PRODUCT',
        options: ['Corded', 'Battery'],
      });
      const power = created.attributes[0]!;
      expect(power.key).toBe('power_source');

      const body = {
        label: 'Power',
        dataType: 'SELECT',
        scope: 'PRODUCT',
        options: ['Corded', 'Battery', 'Gas'],
      };
      const renamed = await owner.put(`/categories/${cat.id}/attributes/${power.id}`, body);
      expect(renamed.status).toBe(200);
      const after = (renamed.body.data as CategoryDetail).attributes[0]!;
      expect(after).toMatchObject({ key: 'power_source', label: 'Power' });
      expect(after.options).toHaveLength(3);

      expect(
        (
          await owner.put(`/categories/${cat.id}/attributes/${power.id}`, {
            ...body,
            dataType: 'TEXT',
            options: [],
          })
        ).status,
      ).toBe(422);
      expect(
        (
          await owner.put(`/categories/${cat.id}/attributes/${power.id}`, {
            ...body,
            scope: 'ASSET',
          })
        ).status,
      ).toBe(422);
      // A choice attribute needs choices.
      expect(
        (
          await owner.post(`/categories/${cat.id}/attributes`, {
            label: 'Colour',
            dataType: 'SELECT',
            scope: 'PRODUCT',
          })
        ).status,
      ).toBe(422);
    });

    it('removes stored values when an attribute is deleted', async () => {
      const { owner, main } = await business('Cleanup Rentals');
      const cat = await category(owner, 'Cameras', 'SERIALIZED');
      await attribute(owner, cat.id, { label: 'Brand', dataType: 'TEXT', scope: 'PRODUCT' });
      await attribute(owner, cat.id, { label: 'Mount', dataType: 'TEXT', scope: 'PRODUCT' });
      const withAsset = await attribute(owner, cat.id, {
        label: 'Shutter count',
        dataType: 'NUMBER',
        scope: 'ASSET',
      });
      const camera = await product(owner, cat.id, 'SERIALIZED', {
        attributes: { brand: 'Sony', mount: 'E' },
      });
      const asset: AssetDetail = (
        await owner.post('/assets', {
          productId: camera.id,
          branchId: main.id,
          assetTag: unique('CAM'),
          attributes: { shutter_count: 1200 },
        })
      ).body.data;
      expect(asset.attributes).toEqual({ shutter_count: 1200 });

      const brand = withAsset.attributes.find((a) => a.key === 'brand')!;
      const shutter = withAsset.attributes.find((a) => a.key === 'shutter_count')!;
      await owner.delete(`/categories/${cat.id}/attributes/${brand.id}`).expect(200);
      await owner.delete(`/categories/${cat.id}/attributes/${shutter.id}`).expect(200);

      const productAfter: ProductDetail = (await owner.get(`/products/${camera.id}`).expect(200))
        .body.data;
      expect(productAfter.attributes).toEqual({ mount: 'E' });
      const assetAfter: AssetDetail = (await owner.get(`/assets/${asset.id}`).expect(200)).body
        .data;
      expect(assetAfter.attributes).toEqual({});
    });

    it('deletes only empty categories', async () => {
      const { owner } = await business('Delete Rentals');
      const parent = await category(owner, 'Parent', 'QUANTITY');
      const child = await category(owner, 'Child', 'QUANTITY', { parentId: parent.id });
      const item = await product(owner, child.id, 'QUANTITY');

      const withChildren = await owner.delete(`/categories/${parent.id}`);
      expect(withChildren.status).toBe(409);
      expect(withChildren.body.error.code).toBe('IN_USE');
      expect((await owner.delete(`/categories/${child.id}`)).body.error.code).toBe('IN_USE');

      // Archiving is always possible, and an archived category takes no new products.
      await owner.patch(`/categories/${child.id}/status`, { status: 'ARCHIVED' }).expect(200);
      const refused = await owner.post('/products', {
        categoryId: child.id,
        name: 'Late',
        inventoryModel: 'QUANTITY',
      });
      expect(detailsOf(refused).categoryId).toMatch(/archived/);

      await owner.delete(`/products/${item.id}`).expect(204);
      await owner.delete(`/categories/${child.id}`).expect(204);
      await owner.delete(`/categories/${parent.id}`).expect(204);
    });
  });

  // -------------------------------------------------------------------------
  describe('products', () => {
    it('validates attribute values against the category definitions', async () => {
      const { owner } = await business('Validation Rentals');
      const cat = await category(owner, 'Cars', 'SERIALIZED');
      await attribute(owner, cat.id, {
        label: 'Make',
        dataType: 'TEXT',
        scope: 'PRODUCT',
        isRequired: true,
      });
      await attribute(owner, cat.id, {
        label: 'Year',
        dataType: 'NUMBER',
        scope: 'PRODUCT',
        validation: { min: 1950, max: 2100 },
      });
      await attribute(owner, cat.id, {
        label: 'Transmission',
        dataType: 'SELECT',
        scope: 'PRODUCT',
        options: ['Automatic', 'Manual'],
      });
      await attribute(owner, cat.id, {
        label: 'Plate',
        dataType: 'TEXT',
        scope: 'ASSET',
        isRequired: true,
      });
      const base = { categoryId: cat.id, name: 'Sedan', inventoryModel: 'SERIALIZED' };

      const missing = await owner.post('/products', base);
      expect(missing.status).toBe(422);
      expect(detailsOf(missing)).toEqual({ 'attributes.make': 'Make is required' });

      const wrong = await owner.post('/products', {
        ...base,
        attributes: { make: 'Toyota', year: 1800, transmission: 'CVT', colour: 'red' },
      });
      expect(wrong.status).toBe(422);
      expect(Object.keys(detailsOf(wrong)).sort()).toEqual([
        'attributes.colour',
        'attributes.transmission',
        'attributes.year',
      ]);
      // An asset attribute is not a product attribute.
      const wrongScope = await owner.post('/products', {
        ...base,
        attributes: { make: 'Toyota', plate: 'ABC' },
      });
      expect(detailsOf(wrongScope)).toHaveProperty(['attributes.plate']);

      const ok = await owner.post('/products', {
        ...base,
        attributes: { make: ' Toyota ', year: 2022, transmission: 'Manual' },
      });
      expect(ok.status).toBe(201);
      const sedan: ProductDetail = ok.body.data;
      expect(sedan.attributes).toEqual({ make: 'Toyota', year: 2022, transmission: 'Manual' });
      expect(sedan.status).toBe('DRAFT');
      expect(sedan.attributeDefinitions.map((d) => d.key).sort()).toEqual([
        'make',
        'transmission',
        'year',
      ]);
      expect(sedan.assetAttributeDefinitions.map((d) => d.key)).toEqual(['plate']);

      // Updates are validated the same way.
      const update = await owner.put(`/products/${sedan.id}`, {
        ...base,
        attributes: { make: 'Toyota', year: 'old' },
      });
      expect(detailsOf(update)).toEqual({ 'attributes.year': 'Enter a number' });
    });

    it('keeps every category-specific field out of the product table', async () => {
      const columns = await t.platform.$queryRaw<{ column_name: string }[]>`
        SELECT column_name FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'rental_products'`;
      expect(columns.map((column) => column.column_name).sort()).toEqual([
        'attributes',
        'category_id',
        'created_at',
        'description',
        'id',
        'inventory_model',
        'name',
        'replacement_value',
        'sku',
        'slug',
        'status',
        'tenant_id',
        'updated_at',
      ]);
    });

    it('keeps SKUs unique across products and variants, and slugs unique', async () => {
      const { owner } = await business('Sku Rentals');
      const cat = await category(owner, 'Dresses', 'SERIALIZED');
      const sku = unique('GOWN');
      const first: ProductDetail = (
        await owner.post('/products', {
          categoryId: cat.id,
          name: 'Evening gown',
          sku,
          inventoryModel: 'SERIALIZED',
        })
      ).body.data;
      const sameName = await owner.post('/products', {
        categoryId: cat.id,
        name: 'Evening gown',
        inventoryModel: 'SERIALIZED',
      });
      expect(sameName.status).toBe(201);
      expect(sameName.body.data.slug).toBe(`${first.slug}-2`);

      const sameSku = await owner.post('/products', {
        categoryId: cat.id,
        name: 'Other',
        sku,
        inventoryModel: 'SERIALIZED',
      });
      expect(detailsOf(sameSku)).toHaveProperty('sku');
      const variantSku = await owner.post(`/products/${first.id}/variants`, { name: 'M', sku });
      expect(detailsOf(variantSku)).toHaveProperty('sku');

      const withVariants: ProductDetail = (
        await owner.post(`/products/${first.id}/variants`, { name: 'M' })
      ).body.data;
      expect(withVariants.variants.map((v) => v.name)).toEqual(['M']);
      expect(
        detailsOf(await owner.post(`/products/${first.id}/variants`, { name: 'm' })),
      ).toHaveProperty('name');
    });

    it('lists with search, filters, sorting, and pagination', async () => {
      const { owner } = await business('Listing Rentals');
      const tools = await category(owner, 'Tools', 'SERIALIZED');
      const drills = await category(owner, 'Drills', 'SERIALIZED', { parentId: tools.id });
      const chairs = await category(owner, 'Chairs', 'QUANTITY');
      await owner.post('/products', {
        categoryId: tools.id,
        name: 'Angle grinder',
        sku: unique('AG'),
        inventoryModel: 'SERIALIZED',
      });
      await owner.post('/products', {
        categoryId: drills.id,
        name: 'Hammer drill',
        sku: unique('HD'),
        inventoryModel: 'SERIALIZED',
      });
      const chair: ProductDetail = (
        await owner.post('/products', {
          categoryId: chairs.id,
          name: 'Folding chair',
          inventoryModel: 'QUANTITY',
        })
      ).body.data;
      await owner.patch(`/products/${chair.id}/status`, { status: 'ACTIVE' }).expect(200);

      const names = async (query: string) =>
        ((await owner.get(`/products?${query}`).expect(200)).body.data as ProductSummary[]).map(
          (p) => p.name,
        );

      expect(await names('sort=name')).toEqual(['Angle grinder', 'Folding chair', 'Hammer drill']);
      expect(await names('sort=-name')).toEqual(['Hammer drill', 'Folding chair', 'Angle grinder']);
      expect(await names('q=DRILL')).toEqual(['Hammer drill']);
      // A parent category includes its subcategories.
      expect(await names(`categoryId=${tools.id}`)).toEqual(['Angle grinder', 'Hammer drill']);
      expect(await names('status=ACTIVE')).toEqual(['Folding chair']);
      expect(await names('inventoryModel=QUANTITY')).toEqual(['Folding chair']);

      const paged = await owner.get('/products?pageSize=2&page=2&sort=name').expect(200);
      expect((paged.body.data as ProductSummary[]).map((p) => p.name)).toEqual(['Hammer drill']);
      expect(paged.body.meta.pagination).toEqual({ page: 2, pageSize: 2, total: 3, totalPages: 2 });
      expect((await owner.get('/products?pageSize=1000')).status).toBe(422);
    });

    it('links bundles, accessories, and add-ons without nesting bundles', async () => {
      const { owner } = await business('Bundle Rentals');
      const cat = await category(owner, 'Party', 'QUANTITY');
      const [tent, table, chair, kit] = await Promise.all([
        product(owner, cat.id, 'QUANTITY'),
        product(owner, cat.id, 'QUANTITY'),
        product(owner, cat.id, 'QUANTITY'),
        product(owner, cat.id, 'QUANTITY'),
      ]);
      const saved = await owner.put(`/products/${kit!.id}/links`, {
        links: [
          { type: 'BUNDLE_COMPONENT', linkedProductId: table!.id, quantity: 2 },
          { type: 'BUNDLE_COMPONENT', linkedProductId: chair!.id, quantity: 8 },
          { type: 'ADD_ON', linkedProductId: tent!.id, isRequired: false },
        ],
      });
      expect(saved.status).toBe(200);
      expect((saved.body.data as ProductDetail).links).toHaveLength(3);

      const self = await owner.put(`/products/${kit!.id}/links`, {
        links: [{ type: 'ACCESSORY', linkedProductId: kit!.id }],
      });
      expect(self.status).toBe(422);
      // A bundle cannot be a component of another bundle, in either direction.
      const nested = await owner.put(`/products/${tent!.id}/links`, {
        links: [{ type: 'BUNDLE_COMPONENT', linkedProductId: kit!.id }],
      });
      expect(nested.status).toBe(422);
      const reverse = await owner.put(`/products/${table!.id}/links`, {
        links: [{ type: 'BUNDLE_COMPONENT', linkedProductId: chair!.id }],
      });
      expect(reverse.status).toBe(422);

      // Replacing with an empty list clears them.
      const cleared = await owner.put(`/products/${kit!.id}/links`, { links: [] });
      expect((cleared.body.data as ProductDetail).links).toEqual([]);
    });
  });

  // -------------------------------------------------------------------------
  describe('the three inventory models', () => {
    it('stocks each model its own way and refuses the others', async () => {
      const { owner, tenantId, main } = await business('Three Model Rentals');
      const cat = await category(owner, 'Mixed', 'SERIALIZED');
      const camera = await product(owner, cat.id, 'SERIALIZED');
      const chair = await product(owner, cat.id, 'QUANTITY');
      const court = await product(owner, cat.id, 'RESOURCE');

      // Serialized: assets.
      const asset = await owner.post('/assets', {
        productId: camera.id,
        branchId: main.id,
        assetTag: unique('A'),
      });
      expect(asset.status).toBe(201);
      // Quantity: counted stock.
      const stock = await owner.post('/inventory/receive', {
        productId: chair.id,
        branchId: main.id,
        quantity: 40,
      });
      expect(stock.status).toBe(200);
      expect(stock.body.data).toMatchObject({
        quantityTotal: 40,
        quantityUnavailable: 0,
        quantityRentable: 40,
      });
      // Resource: bookable resources.
      const resource = await owner.post('/resources', {
        productId: court.id,
        branchId: main.id,
        code: unique('CT').toUpperCase(),
        name: 'Court 1',
      });
      expect(resource.status).toBe(201);

      const stockOf = async (id: string) =>
        ((await owner.get(`/products/${id}`).expect(200)).body.data as ProductDetail).stock;
      expect(await stockOf(camera.id)).toEqual({ total: 1, available: 1 });
      expect(await stockOf(chair.id)).toEqual({ total: 40, available: 40 });
      expect(await stockOf(court.id)).toEqual({ total: 1, available: 1 });

      // Each kind of stock is refused for the other models.
      const tag = () => unique('X');
      for (const wrong of [chair, court]) {
        const refused = await owner.post('/assets', {
          productId: wrong.id,
          branchId: main.id,
          assetTag: tag(),
        });
        expect(detailsOf(refused)).toHaveProperty('productId');
      }
      for (const wrong of [camera, court]) {
        const refused = await owner.post('/inventory/receive', {
          productId: wrong.id,
          branchId: main.id,
          quantity: 1,
        });
        expect(detailsOf(refused)).toHaveProperty('productId');
      }
      for (const wrong of [camera, chair]) {
        const refused = await owner.post('/resources', {
          productId: wrong.id,
          branchId: main.id,
          code: unique('R').toUpperCase(),
          name: 'Wrong',
        });
        expect(detailsOf(refused)).toHaveProperty('productId');
      }

      // The database refuses the same mismatches on its own.
      await expect(
        t.platform.asset.create({
          data: { tenantId, productId: chair.id, branchId: main.id, assetTag: tag() },
        }),
      ).rejects.toThrow();
      await expect(
        t.platform.inventoryBalance.create({
          data: { tenantId, productId: camera.id, branchId: main.id },
        }),
      ).rejects.toThrow();
      await expect(
        t.platform.bookableResource.create({
          data: { tenantId, productId: chair.id, branchId: main.id, code: tag(), name: 'Wrong' },
        }),
      ).rejects.toThrow();

      // Once stocked, a product keeps its model — in the API and in the database.
      const change = await owner.put(`/products/${chair.id}`, {
        categoryId: cat.id,
        name: chair.name,
        sku: chair.sku,
        inventoryModel: 'SERIALIZED',
      });
      expect(detailsOf(change)).toHaveProperty('inventoryModel');
      await expect(
        t.platform.rentalProduct.update({
          where: { id: chair.id },
          data: { inventoryModel: 'SERIALIZED' },
        }),
      ).rejects.toThrow();

      // And it cannot be deleted, only archived.
      const removal = await owner.delete(`/products/${chair.id}`);
      expect(removal.status).toBe(409);
      expect(removal.body.error.code).toBe('IN_USE');
      await owner.patch(`/products/${chair.id}/status`, { status: 'ARCHIVED' }).expect(200);
    });
  });

  // -------------------------------------------------------------------------
  describe('serialized assets', () => {
    async function setup(name: string) {
      const context = await business(name);
      const cat = await category(context.owner, 'Vehicles', 'SERIALIZED');
      await attribute(context.owner, cat.id, {
        label: 'Plate number',
        dataType: 'TEXT',
        scope: 'ASSET',
        isRequired: true,
      });
      await attribute(context.owner, cat.id, {
        label: 'Mileage',
        dataType: 'NUMBER',
        scope: 'ASSET',
        validation: { min: 0 },
      });
      const car = await product(context.owner, cat.id, 'SERIALIZED');
      const register = (extra: object = {}) =>
        context.owner.post('/assets', {
          productId: car.id,
          branchId: context.main.id,
          assetTag: unique('CAR'),
          attributes: { plate_number: 'ABC 1234' },
          ...extra,
        });
      return { ...context, car, register };
    }

    it('registers assets with per-item attributes and unique tags', async () => {
      const { owner, register } = await setup('Asset Rentals');
      const missing = await register({ attributes: {} });
      expect(detailsOf(missing)).toEqual({ 'attributes.plate_number': 'Plate number is required' });
      expect(
        detailsOf(await register({ attributes: { plate_number: 'X', mileage: -1 } })),
      ).toHaveProperty(['attributes.mileage']);

      const tag = unique('Car');
      const created = await register({
        assetTag: tag,
        serialNumber: 'VIN123',
        purchaseCost: '850000.00',
        purchaseDate: '2025-03-01',
      });
      expect(created.status).toBe(201);
      const asset: AssetDetail = created.body.data;
      expect(asset).toMatchObject({
        assetTag: tag,
        condition: 'GOOD',
        operationalStatus: 'AVAILABLE',
        purchaseCost: '850000.00',
        purchaseDate: '2025-03-01',
        attributes: { plate_number: 'ABC 1234' },
      });
      expect(asset.conditionHistory).toHaveLength(1);
      expect(asset.movements.map((m) => m.type)).toEqual(['ASSET_REGISTERED']);
      expect(asset.movements[0]!.performedBy).toBe('Olivia Owner');

      // Tags differ by more than case.
      expect(detailsOf(await register({ assetTag: tag.toUpperCase() }))).toHaveProperty('assetTag');
      expect((await register({ assetTag: 'has space' })).status).toBe(422);

      const found = (await owner.get(`/assets?q=vin123`).expect(200)).body.data as { id: string }[];
      expect(found.map((a) => a.id)).toEqual([asset.id]);
    });

    it('keeps condition and operational status as separate facts', async () => {
      const { owner, register } = await setup('Condition Rentals');
      const asset: AssetDetail = (await register()).body.data;

      const worn: AssetDetail = (
        await owner.post(`/assets/${asset.id}/condition`, {
          condition: 'DAMAGED',
          notes: 'Dent on door',
        })
      ).body.data;
      // Recording damage does not, by itself, take the asset out of service.
      expect(worn).toMatchObject({ condition: 'DAMAGED', operationalStatus: 'AVAILABLE' });
      expect(worn.conditionHistory.map((entry) => entry.condition)).toEqual(['DAMAGED', 'GOOD']);

      const inShop: AssetDetail = (
        await owner.post(`/assets/${asset.id}/status`, {
          status: 'MAINTENANCE',
          reason: 'Body repair',
        })
      ).body.data;
      expect(inShop).toMatchObject({ condition: 'DAMAGED', operationalStatus: 'MAINTENANCE' });
      expect(inShop.movements[0]).toMatchObject({
        type: 'ASSET_STATUS_CHANGED',
        quantityDelta: 0,
        reason: 'Body repair',
      });

      const stock = ((await owner.get(`/products/${asset.product.id}`)).body.data as ProductDetail)
        .stock;
      expect(stock).toEqual({ total: 1, available: 0 });
      // RETIRED is not reachable through a status change.
      expect((await owner.post(`/assets/${asset.id}/status`, { status: 'RETIRED' })).status).toBe(
        422,
      );
    });

    it('transfers between branches and retires for good', async () => {
      const { owner, tenantId, main, north, register } = await setup('Transfer Rentals');
      const asset: AssetDetail = (await register()).body.data;

      expect(
        detailsOf(await owner.post(`/assets/${asset.id}/transfer`, { branchId: main.id })),
      ).toHaveProperty('branchId');
      const moved: AssetDetail = (
        await owner.post(`/assets/${asset.id}/transfer`, {
          branchId: north.id,
          reason: 'Rebalancing',
        })
      ).body.data;
      expect(moved.branch.id).toBe(north.id);
      const transfer = moved.movements.filter((m) => m.type.startsWith('TRANSFER'));
      expect(transfer.map((m) => [m.type, m.branch.id, m.quantityDelta]).sort()).toEqual(
        [
          ['TRANSFER_IN', north.id, 1],
          ['TRANSFER_OUT', main.id, -1],
        ].sort(),
      );

      expect((await owner.post(`/assets/${asset.id}/retire`, { reason: '' })).status).toBe(422);
      const retired: AssetDetail = (
        await owner.post(`/assets/${asset.id}/retire`, { reason: 'Sold' })
      ).body.data;
      expect(retired).toMatchObject({ operationalStatus: 'RETIRED', retirementReason: 'Sold' });
      expect(retired.retiredAt).not.toBeNull();
      expect(
        ((await owner.get(`/products/${asset.product.id}`)).body.data as ProductDetail).stock,
      ).toEqual({
        total: 0,
        available: 0,
      });

      // Nothing changes a retired asset.
      for (const attempt of [
        owner.post(`/assets/${asset.id}/status`, { status: 'AVAILABLE' }),
        owner.post(`/assets/${asset.id}/transfer`, { branchId: main.id }),
        owner.post(`/assets/${asset.id}/condition`, { condition: 'GOOD' }),
        owner.post(`/assets/${asset.id}/retire`, { reason: 'Again' }),
      ]) {
        expect((await attempt).status).toBe(409);
      }

      // History cannot be rewritten, even by the platform's own database role.
      const movement = await t.platform.inventoryMovement.findFirstOrThrow({
        where: { tenantId, assetId: asset.id },
      });
      await expect(
        t.platform.inventoryMovement.update({
          where: { id: movement.id },
          data: { reason: 'edited' },
        }),
      ).rejects.toThrow();
      await expect(
        t.platform.inventoryMovement.delete({ where: { id: movement.id } }),
      ).rejects.toThrow();
      const log = await t.platform.assetConditionLog.findFirstOrThrow({
        where: { tenantId, assetId: asset.id },
      });
      await expect(
        t.platform.assetConditionLog.delete({ where: { id: log.id } }),
      ).rejects.toThrow();
    });

    it('applies simultaneous transfers one after the other', async () => {
      const { owner, tenantId, north, register } = await setup('Race Transfer Rentals');
      const asset: AssetDetail = (await register()).body.data;
      const results = await Promise.all(
        Array.from({ length: 4 }, () =>
          owner.post(`/assets/${asset.id}/transfer`, { branchId: north.id }),
        ),
      );
      // One moves it; the rest find it already there.
      expect(results.map((r) => r.status).sort()).toEqual([200, 422, 422, 422]);
      const movements = await t.platform.inventoryMovement.count({
        where: { tenantId, assetId: asset.id, type: { in: ['TRANSFER_IN', 'TRANSFER_OUT'] } },
      });
      expect(movements).toBe(2);
    });
  });

  // -------------------------------------------------------------------------
  describe('quantity stock', () => {
    async function setup(name: string) {
      const context = await business(name);
      const cat = await category(context.owner, 'Furniture', 'QUANTITY');
      const chair = await product(context.owner, cat.id, 'QUANTITY');
      const key = { productId: chair.id, branchId: context.main.id };
      return { ...context, chair, key };
    }
    const balance = (response: { body: { data: BalanceInfo } }) => {
      const { quantityTotal, quantityUnavailable, quantityRentable } = response.body.data;
      return [quantityTotal, quantityUnavailable, quantityRentable];
    };

    it('receives, counts, holds back, writes off, and transfers', async () => {
      const { owner, tenantId, north, chair, key } = await setup('Stock Rentals');
      expect(balance(await owner.post('/inventory/receive', { ...key, quantity: 100 }))).toEqual([
        100, 0, 100,
      ]);

      // A count needs a reason and records the difference.
      expect((await owner.post('/inventory/adjust', { ...key, countedTotal: 97 })).status).toBe(
        422,
      );
      expect(
        balance(
          await owner.post('/inventory/adjust', { ...key, countedTotal: 97, reason: 'Stock take' }),
        ),
      ).toEqual([97, 0, 97]);

      // Hold back broken units, then write some of them off.
      expect(
        balance(
          await owner.post('/inventory/availability', {
            ...key,
            quantity: 7,
            available: false,
            reason: 'Broken legs',
          }),
        ),
      ).toEqual([97, 7, 90]);
      expect(
        detailsOf(
          await owner.post('/inventory/availability', { ...key, quantity: 91, available: false }),
        ),
      ).toHaveProperty('quantity');
      expect(
        detailsOf(
          await owner.post('/inventory/availability', { ...key, quantity: 8, available: true }),
        ),
      ).toHaveProperty('quantity');
      expect(
        balance(
          await owner.post('/inventory/write-off', {
            ...key,
            quantity: 5,
            fromUnavailable: true,
            reason: 'Beyond repair',
          }),
        ),
      ).toEqual([92, 2, 90]);
      expect(
        detailsOf(
          await owner.post('/inventory/write-off', {
            ...key,
            quantity: 3,
            fromUnavailable: true,
            reason: 'Too many',
          }),
        ),
      ).toHaveProperty('quantity');
      expect(
        balance(
          await owner.post('/inventory/availability', { ...key, quantity: 2, available: true }),
        ),
      ).toEqual([92, 0, 92]);
      // A count cannot go below what is held back.
      await owner.post('/inventory/availability', { ...key, quantity: 10, available: false });
      expect(
        detailsOf(
          await owner.post('/inventory/adjust', { ...key, countedTotal: 9, reason: 'Recount' }),
        ),
      ).toHaveProperty('countedTotal');
      await owner.post('/inventory/availability', { ...key, quantity: 10, available: true });

      // Transfers move rentable units and never more than there are.
      const transfer = { productId: chair.id, fromBranchId: key.branchId, toBranchId: north.id };
      expect(
        detailsOf(await owner.post('/inventory/transfer', { ...transfer, quantity: 93 })),
      ).toHaveProperty('quantity');
      expect(
        balance(
          await owner.post('/inventory/transfer', {
            ...transfer,
            quantity: 30,
            reason: 'Event up north',
          }),
        ),
      ).toEqual([62, 0, 62]);
      expect(
        (
          await owner.post('/inventory/transfer', {
            ...transfer,
            toBranchId: key.branchId,
            quantity: 1,
          })
        ).status,
      ).toBe(422);

      const balances = (await owner.get(`/inventory/balances?productId=${chair.id}`).expect(200))
        .body.data as BalanceInfo[];
      expect(balances.map((b) => [b.branch.id, b.quantityTotal]).sort()).toEqual(
        [
          [key.branchId, 62],
          [north.id, 30],
        ].sort(),
      );
      expect(((await owner.get(`/products/${chair.id}`)).body.data as ProductDetail).stock).toEqual(
        { total: 92, available: 92 },
      );

      // The balance always equals the sum of its movements.
      const sums = await t.platform.inventoryMovement.groupBy({
        by: ['branchId'],
        where: { tenantId, productId: chair.id },
        _sum: { quantityDelta: true, unavailableDelta: true },
      });
      expect(
        sums.map((s) => [s.branchId, s._sum.quantityDelta, s._sum.unavailableDelta]).sort(),
      ).toEqual(
        [
          [key.branchId, 62, 0],
          [north.id, 30, 0],
        ].sort(),
      );
      const history = (
        await owner.get(`/inventory/movements?productId=${chair.id}&type=TRANSFER_OUT`).expect(200)
      ).body.data as MovementInfo[];
      expect(history).toHaveLength(1);
      expect(history[0]).toMatchObject({
        quantityDelta: -30,
        reason: 'Event up north',
        performedBy: 'Olivia Owner',
      });
    });

    it('never lets simultaneous write-offs take more than there is', async () => {
      const { owner, tenantId, key } = await setup('Race Stock Rentals');
      await owner.post('/inventory/receive', { ...key, quantity: 5 });
      const results = await Promise.all(
        Array.from({ length: 12 }, () =>
          owner.post('/inventory/write-off', { ...key, quantity: 1, reason: 'Race' }),
        ),
      );
      expect(results.filter((r) => r.status === 200)).toHaveLength(5);
      expect(results.filter((r) => r.status === 422)).toHaveLength(7);
      const row = await t.platform.inventoryBalance.findFirstOrThrow({
        where: { tenantId, productId: key.productId },
      });
      expect(row.quantityTotal).toBe(0);
    });

    it('creates one balance row when the first receipts arrive together', async () => {
      const { owner, tenantId, key } = await setup('Race Receive Rentals');
      const results = await Promise.all(
        Array.from({ length: 6 }, () => owner.post('/inventory/receive', { ...key, quantity: 3 })),
      );
      expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200, 200, 200]);
      const rows = await t.platform.inventoryBalance.findMany({
        where: { tenantId, productId: key.productId },
      });
      expect(rows).toHaveLength(1);
      expect(rows[0]!.quantityTotal).toBe(18);
    });

    it('keeps opposite transfers consistent', async () => {
      const { owner, tenantId, north, chair, key } = await setup('Race Swap Rentals');
      await owner.post('/inventory/receive', { ...key, quantity: 50 });
      await owner.post('/inventory/receive', { ...key, branchId: north.id, quantity: 50 });
      const there = {
        productId: chair.id,
        fromBranchId: key.branchId,
        toBranchId: north.id,
        quantity: 4,
      };
      const back = {
        productId: chair.id,
        fromBranchId: north.id,
        toBranchId: key.branchId,
        quantity: 3,
      };
      const results = await Promise.all(
        Array.from({ length: 10 }, (_, index) =>
          owner.post('/inventory/transfer', index % 2 ? there : back),
        ),
      );
      expect(results.map((r) => r.status)).toEqual(Array.from({ length: 10 }, () => 200));
      const rows = await t.platform.inventoryBalance.findMany({
        where: { tenantId, productId: chair.id },
      });
      const byBranch = Object.fromEntries(rows.map((row) => [row.branchId, row.quantityTotal]));
      expect(byBranch[key.branchId]).toBe(50 - 5 * 4 + 5 * 3);
      expect(byBranch[north.id]).toBe(50 + 5 * 4 - 5 * 3);
    });

    it('refuses impossible quantities in the database itself', async () => {
      const { owner, tenantId, key } = await setup('Check Rentals');
      await owner.post('/inventory/receive', { ...key, quantity: 2 });
      const row = await t.platform.inventoryBalance.findFirstOrThrow({
        where: { tenantId, productId: key.productId },
      });
      await expect(
        t.platform.inventoryBalance.update({ where: { id: row.id }, data: { quantityTotal: -1 } }),
      ).rejects.toThrow();
      await expect(
        t.platform.inventoryBalance.update({
          where: { id: row.id },
          data: { quantityUnavailable: 3 },
        }),
      ).rejects.toThrow();
    });

    it('stocks products with variants per variant', async () => {
      const { owner, chair, key } = await setup('Variant Rentals');
      const withVariants: ProductDetail = (
        await owner.post(`/products/${chair.id}/variants`, { name: 'White' })
      ).body.data;
      await owner.post(`/products/${chair.id}/variants`, { name: 'Black' });
      const white = withVariants.variants[0]!;
      const other = await product(owner, chair.category.id, 'QUANTITY');
      const foreign: ProductDetail = (
        await owner.post(`/products/${other.id}/variants`, { name: 'Red' })
      ).body.data;

      expect(detailsOf(await owner.post('/inventory/receive', { ...key, quantity: 5 }))).toEqual({
        variantId: 'Choose a variant',
      });
      expect(
        detailsOf(
          await owner.post('/inventory/receive', {
            ...key,
            variantId: foreign.variants[0]!.id,
            quantity: 5,
          }),
        ),
      ).toHaveProperty('variantId');
      const received = await owner.post('/inventory/receive', {
        ...key,
        variantId: white.id,
        quantity: 5,
      });
      expect(received.body.data.variant).toEqual({ id: white.id, name: 'White' });

      // A variant with stock can be made inactive but not deleted.
      const removal = await owner.delete(`/products/${chair.id}/variants/${white.id}`);
      expect(removal.body.error.code).toBe('IN_USE');
      await owner
        .put(`/products/${chair.id}/variants/${white.id}`, { name: 'White', isActive: false })
        .expect(200);
      expect(
        detailsOf(
          await owner.post('/inventory/receive', { ...key, variantId: white.id, quantity: 1 }),
        ),
      ).toHaveProperty('variantId');
      // …and its remaining stock can still be written off.
      expect(
        (
          await owner.post('/inventory/write-off', {
            ...key,
            variantId: white.id,
            quantity: 5,
            reason: 'Discontinued',
          })
        ).status,
      ).toBe(200);
    });
  });

  // -------------------------------------------------------------------------
  describe('bookable resources', () => {
    it('creates resources with attributes and a weekly schedule', async () => {
      const { owner, main } = await business('Court Rentals');
      const cat = await category(owner, 'Courts', 'RESOURCE');
      await attribute(owner, cat.id, {
        label: 'Surface',
        dataType: 'SELECT',
        scope: 'ASSET',
        options: ['Hardwood', 'Clay'],
      });
      const badminton = await product(owner, cat.id, 'RESOURCE');
      const code = unique('BC').toUpperCase();

      const wrong = await owner.post('/resources', {
        productId: badminton.id,
        branchId: main.id,
        code,
        name: 'Court 1',
        attributes: { surface: 'Ice' },
      });
      expect(detailsOf(wrong)).toHaveProperty(['attributes.surface']);
      const created = await owner.post('/resources', {
        productId: badminton.id,
        branchId: main.id,
        code: code.toLowerCase(),
        name: 'Court 1',
        capacity: 4,
        attributes: { surface: 'Hardwood' },
      });
      expect(created.status).toBe(201);
      const court: ResourceDetail = created.body.data;
      expect(court).toMatchObject({
        code,
        capacity: 4,
        status: 'ACTIVE',
        attributes: { surface: 'Hardwood' },
        schedule: [],
      });
      expect(
        detailsOf(
          await owner.post('/resources', {
            productId: badminton.id,
            branchId: main.id,
            code,
            name: 'Court 2',
          }),
        ),
      ).toHaveProperty('code');

      const windows = [
        { dayOfWeek: 0, opens: '06:00', closes: '12:00', slotMinutes: 60 },
        { dayOfWeek: 0, opens: '13:00', closes: '22:00', slotMinutes: 30 },
        { dayOfWeek: 6, opens: '08:00', closes: '24:00', slotMinutes: 60 },
      ];
      const scheduled: ResourceDetail = (
        await owner.put(`/resources/${court.id}/schedule`, { windows }).expect(200)
      ).body.data;
      expect(scheduled.schedule).toEqual(windows);
      const overlapping = await owner.put(`/resources/${court.id}/schedule`, {
        windows: [windows[0], { dayOfWeek: 0, opens: '11:00', closes: '14:00', slotMinutes: 60 }],
      });
      expect(overlapping.status).toBe(422);
      // A refused change leaves the schedule as it was.
      expect(
        ((await owner.get(`/resources/${court.id}`)).body.data as ResourceDetail).schedule,
      ).toEqual(windows);

      await owner.patch(`/resources/${court.id}/status`, { status: 'MAINTENANCE' }).expect(200);
      expect(
        ((await owner.get(`/products/${badminton.id}`)).body.data as ProductDetail).stock,
      ).toEqual({ total: 1, available: 0 });
      await owner.delete(`/resources/${court.id}`).expect(204);
      expect((await owner.get(`/resources/${court.id}`)).status).toBe(404);
    });
  });

  // -------------------------------------------------------------------------
  describe('import and export', () => {
    it('imports products all or nothing and exports them back', async () => {
      const { owner } = await business('Import Rentals');
      const cat = await category(owner, 'Cameras', 'SERIALIZED');
      await attribute(owner, cat.id, {
        label: 'Brand',
        dataType: 'TEXT',
        scope: 'PRODUCT',
        isRequired: true,
      });
      await attribute(owner, cat.id, {
        label: 'Kit',
        dataType: 'MULTI_SELECT',
        scope: 'PRODUCT',
        options: ['Bag', 'Tripod'],
      });
      const [skuA, skuB] = [unique('CAM-A'), unique('CAM-B')];
      const header =
        'name,sku,category,inventory_model,status,replacement_value,description,attr:brand,attr:kit';

      const bad = [
        header,
        `Alpha,${skuA},cameras,SERIALIZED,ACTIVE,45000,"Full frame, boxed",Sony,Bag; Tripod`,
        `Beta,${skuA},cameras,SERIALIZED,,,,Canon,`,
        `Gamma,,nowhere,SERIALIZED,,,,Nikon,`,
        `Delta,,cameras,WEEKLY,,12.345,,,Drone`,
      ].join('\n');
      const refused = await owner.post('/products/import', { csv: bad });
      expect(refused.status).toBe(200);
      const failure: ImportResult = refused.body.data;
      expect(failure.created).toBe(0);
      expect(failure.errors.map((e) => [e.row, e.column])).toEqual(
        expect.arrayContaining([
          [3, 'sku'],
          [4, 'category'],
          [5, 'inventory_model'],
          [5, 'replacement_value'],
        ]),
      );
      expect((await owner.get('/products').expect(200)).body.meta.pagination.total).toBe(0);

      expect(
        (await owner.post('/products/import', { csv: 'name,category\nA,cameras' })).status,
      ).toBe(422);
      expect((await owner.post('/products/import', { csv: `${header},colour\n` })).status).toBe(
        422,
      );

      const good = [
        header,
        `Alpha,${skuA},cameras,serialized,ACTIVE,45000,"Full frame, boxed",Sony,Bag; Tripod`,
        `=Beta,${skuB},Cameras,SERIALIZED,,,,Canon,`,
      ].join('\r\n');
      const done: ImportResult = (
        await owner.post('/products/import', { csv: good }).then((r) => r)
      ).body.data;
      expect(done).toEqual({ created: 2, errors: [] });

      const list = (await owner.get('/products?sort=name').expect(200)).body
        .data as ProductSummary[];
      expect(list.map((p) => [p.name, p.status, p.replacementValue])).toEqual([
        ['=Beta', 'DRAFT', null],
        ['Alpha', 'ACTIVE', '45000.00'],
      ]);
      const alpha: ProductDetail = (await owner.get(`/products/${list[1]!.id}`)).body.data;
      expect(alpha.attributes).toEqual({ brand: 'Sony', kit: ['Bag', 'Tripod'] });

      const exported = (await owner.get('/products/export').expect(200)).body.data as {
        filename: string;
        csv: string;
      };
      expect(exported.filename).toMatch(/^products-\d{4}-\d{2}-\d{2}\.csv$/);
      const lines = exported.csv.trim().split('\r\n');
      expect(lines[0]).toBe(header);
      // A name a spreadsheet would run as a formula is neutralised on the way out.
      expect(lines[1]).toBe(`'=Beta,${skuB},cameras,SERIALIZED,DRAFT,,,Canon,`);
      expect(lines[2]).toBe(
        `Alpha,${skuA},cameras,SERIALIZED,ACTIVE,45000.00,"Full frame, boxed",Sony,Bag; Tripod`,
      );
    });

    it('accepts a file larger than the default request limit', async () => {
      const { owner } = await business('Big Import Rentals');
      await category(owner, 'Bulk', 'QUANTITY');
      const filler = 'x'.repeat(400);
      const rows = Array.from(
        { length: 400 },
        (_, index) => `Item ${index},bulk,QUANTITY,${filler}`,
      );
      const csv = ['name,category,inventory_model,description', ...rows].join('\n');
      expect(csv.length).toBeGreaterThan(150_000);
      const response = await owner.post('/products/import', { csv });
      expect(response.status).toBe(200);
      expect(response.body.data.created).toBe(400);
      // Slugs stay unique across the batch.
      const slugs = await t.platform.rentalProduct.findMany({
        where: { tenantId: owner.context!.tenant!.id },
        select: { slug: true },
      });
      expect(new Set(slugs.map((s) => s.slug)).size).toBe(400);
    });

    it('imports and exports assets', async () => {
      const { owner, tenantId, main } = await business('Asset Import Rentals');
      const cat = await category(owner, 'Cars', 'SERIALIZED');
      await attribute(owner, cat.id, {
        label: 'Plate',
        dataType: 'TEXT',
        scope: 'ASSET',
        isRequired: true,
      });
      const car = await product(owner, cat.id, 'SERIALIZED');
      const chairs = await product(owner, cat.id, 'QUANTITY');
      const [tagA, tagB] = [unique('CAR'), unique('CAR')];
      const header =
        'asset_tag,product_sku,variant,branch_code,serial_number,condition,purchase_cost,attr:plate';

      const bad = [
        header,
        `${tagA},${car.sku},,${main.code},VIN1,GOOD,900000,ABC 111`,
        `${tagA.toLowerCase()},${car.sku},,${main.code},VIN2,GOOD,,ABC 222`,
        `${unique('T')},${chairs.sku},,${main.code},,,,X`,
        `${unique('T')},${car.sku},,NOPE,,,,X`,
        `${unique('T')},${car.sku},,${main.code},,SHINY,,`,
      ].join('\n');
      const failure: ImportResult = (await owner.post('/assets/import', { csv: bad })).body.data;
      expect(failure.created).toBe(0);
      expect(failure.errors.map((e) => [e.row, e.column])).toEqual(
        expect.arrayContaining([
          [3, 'asset_tag'],
          [4, 'product_sku'],
          [5, 'branch_code'],
          [6, 'condition'],
        ]),
      );
      expect(await t.platform.asset.count({ where: { tenantId } })).toBe(0);

      const good = [
        header,
        `${tagA},${car.sku},,${main.code},VIN1,EXCELLENT,900000,ABC 111`,
        `${tagB},${car.sku},,${main.code},,,,ABC 222`,
      ].join('\n');
      expect((await owner.post('/assets/import', { csv: good })).body.data).toEqual({
        created: 2,
        errors: [],
      });
      // Each imported asset has its registration movement and first condition entry.
      expect(
        await t.platform.inventoryMovement.count({ where: { tenantId, type: 'ASSET_REGISTERED' } }),
      ).toBe(2);
      expect(await t.platform.assetConditionLog.count({ where: { tenantId } })).toBe(2);

      const exported = (await owner.get('/assets/export').expect(200)).body.data as { csv: string };
      const lines = exported.csv.trim().split('\r\n');
      expect(lines[0]).toContain('asset_tag,product_sku,variant,branch_code');
      expect(lines).toHaveLength(3);
      expect(lines.find((line) => line.startsWith(`${tagA},`))).toContain(
        'EXCELLENT,AVAILABLE,,900000.00',
      );
    });
  });

  // -------------------------------------------------------------------------
  describe('access control', () => {
    it('requires the catalogue and inventory permissions', async () => {
      const { owner, main } = await business('Permission Rentals');
      const cat = await category(owner, 'Gear', 'QUANTITY');
      const item = await product(owner, cat.id, 'QUANTITY');

      const anonymous = new Browser(t);
      for (const path of [
        '/categories',
        '/products',
        '/assets',
        '/inventory/balances',
        '/inventory/movements',
        '/resources',
      ]) {
        expect((await anonymous.get(path)).status).toBe(401);
      }

      // Staff may look but not change.
      const { browser: staff } = await inviteAndAccept(t, owner, 'STAFF');
      expect((await staff.get('/products')).status).toBe(200);
      expect((await staff.get('/inventory/balances')).status).toBe(200);
      expect(
        (await staff.post('/categories', { name: 'Mine', inventoryModel: 'QUANTITY' })).status,
      ).toBe(403);
      expect(
        (
          await staff.post('/products', {
            categoryId: cat.id,
            name: 'Mine',
            inventoryModel: 'QUANTITY',
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await staff.post('/inventory/receive', {
            productId: item.id,
            branchId: main.id,
            quantity: 1,
          })
        ).status,
      ).toBe(403);
      expect((await staff.post('/products/import', { csv: 'name\nx' })).status).toBe(403);
      expect((await staff.delete(`/products/${item.id}`)).status).toBe(403);

      // The accountant role has neither permission.
      const { browser: accountant } = await inviteAndAccept(t, owner, 'ACCOUNTANT');
      expect((await accountant.get('/products')).status).toBe(403);
      expect((await accountant.get('/assets')).status).toBe(403);
      expect((await accountant.get('/products/export')).status).toBe(403);

      // The inventory manager can do both.
      const { browser: manager } = await inviteAndAccept(t, owner, 'INVENTORY_MANAGER');
      expect(
        (
          await manager.post('/inventory/receive', {
            productId: item.id,
            branchId: main.id,
            quantity: 1,
          })
        ).status,
      ).toBe(200);
      expect(
        (await manager.post('/categories', { name: 'Theirs', inventoryModel: 'QUANTITY' })).status,
      ).toBe(201);
    });

    it('limits a branch-restricted member to their branches', async () => {
      const { owner, main, north } = await business('Restricted Rentals');
      const cat = await category(owner, 'Kit', 'SERIALIZED');
      const serialized = await product(owner, cat.id, 'SERIALIZED');
      const counted = await product(owner, cat.id, 'QUANTITY');
      const courts = await product(owner, cat.id, 'RESOURCE');
      const here: AssetDetail = (
        await owner.post('/assets', {
          productId: serialized.id,
          branchId: main.id,
          assetTag: unique('M'),
        })
      ).body.data;
      const there: AssetDetail = (
        await owner.post('/assets', {
          productId: serialized.id,
          branchId: north.id,
          assetTag: unique('N'),
        })
      ).body.data;
      await owner.post('/inventory/receive', {
        productId: counted.id,
        branchId: main.id,
        quantity: 10,
      });
      await owner.post('/inventory/receive', {
        productId: counted.id,
        branchId: north.id,
        quantity: 20,
      });
      const northCourt: ResourceDetail = (
        await owner.post('/resources', {
          productId: courts.id,
          branchId: north.id,
          code: unique('NC').toUpperCase(),
          name: 'North court',
        })
      ).body.data;

      const { browser: manager, membershipId } = await inviteAndAccept(
        t,
        owner,
        'INVENTORY_MANAGER',
      );
      await owner.put(`/members/${membershipId}/branches`, { branchIds: [main.id] }).expect(200);
      await manager.me();

      const assets = (await manager.get('/assets').expect(200)).body.data as { id: string }[];
      expect(assets.map((a) => a.id)).toEqual([here.id]);
      expect((await manager.get(`/assets/${there.id}`)).status).toBe(404);
      expect(
        (await manager.post(`/assets/${there.id}/retire`, { reason: 'Not mine' })).status,
      ).toBe(404);
      expect((await manager.get(`/resources/${northCourt.id}`)).status).toBe(404);
      expect((await manager.get('/resources').expect(200)).body.data).toEqual([]);

      const balances = (await manager.get('/inventory/balances').expect(200)).body
        .data as BalanceInfo[];
      expect(balances.map((b) => b.branch.id)).toEqual([main.id]);
      const movements = (await manager.get('/inventory/movements').expect(200)).body
        .data as MovementInfo[];
      expect(movements.every((m) => m.branch.id === main.id)).toBe(true);
      // Stock totals count only what they may see.
      expect(
        ((await manager.get(`/products/${counted.id}`)).body.data as ProductDetail).stock.total,
      ).toBe(10);
      expect(
        ((await manager.get(`/products/${serialized.id}`)).body.data as ProductDetail).stock.total,
      ).toBe(1);

      // They cannot put stock into, or move it to, a branch outside their restriction.
      expect(
        detailsOf(
          await manager.post('/assets', {
            productId: serialized.id,
            branchId: north.id,
            assetTag: unique('Z'),
          }),
        ),
      ).toHaveProperty('branchId');
      expect(
        detailsOf(
          await manager.post('/inventory/receive', {
            productId: counted.id,
            branchId: north.id,
            quantity: 1,
          }),
        ),
      ).toHaveProperty('branchId');
      expect(
        detailsOf(await manager.post(`/assets/${here.id}/transfer`, { branchId: north.id })),
      ).toHaveProperty('branchId');
      expect(
        detailsOf(
          await manager.post('/inventory/transfer', {
            productId: counted.id,
            fromBranchId: main.id,
            toBranchId: north.id,
            quantity: 1,
          }),
        ),
      ).toHaveProperty('toBranchId');
      const exported = (await manager.get('/assets/export').expect(200)).body.data as {
        csv: string;
      };
      expect(exported.csv).toContain(here.assetTag);
      expect(exported.csv).not.toContain(there.assetTag);
    });
  });

  // -------------------------------------------------------------------------
  describe('tenant isolation', () => {
    it('keeps every catalogue and inventory record inside its business', async () => {
      const a = await business('Isolation A Rentals');
      const b = await business('Isolation B Rentals');
      const catA = await category(a.owner, 'Private', 'SERIALIZED');
      const attrs = await attribute(a.owner, catA.id, {
        label: 'Secret',
        dataType: 'TEXT',
        scope: 'PRODUCT',
      });
      const productA = await product(a.owner, catA.id, 'SERIALIZED', { name: 'Hidden camera' });
      const assetA: AssetDetail = (
        await a.owner.post('/assets', {
          productId: productA.id,
          branchId: a.main.id,
          assetTag: unique('A'),
        })
      ).body.data;
      const quantityA = await product(a.owner, catA.id, 'QUANTITY');
      await a.owner.post('/inventory/receive', {
        productId: quantityA.id,
        branchId: a.main.id,
        quantity: 9,
      });
      const courtA = await product(a.owner, catA.id, 'RESOURCE');
      const resourceA: ResourceDetail = (
        await a.owner.post('/resources', {
          productId: courtA.id,
          branchId: a.main.id,
          code: unique('RA').toUpperCase(),
          name: 'A court',
        })
      ).body.data;

      // B sees nothing of A's in lists…
      for (const path of [
        '/categories',
        '/products',
        '/assets',
        '/inventory/balances',
        '/inventory/movements',
        '/resources',
      ]) {
        expect((await b.owner.get(path).expect(200)).body.data).toEqual([]);
      }
      expect((await b.owner.get('/products?q=Hidden').expect(200)).body.data).toEqual([]);
      expect((await b.owner.get('/products/export').expect(200)).body.data.csv).not.toContain(
        'Hidden camera',
      );

      // …cannot open or change A's records by ID…
      const attempts = [
        b.owner.get(`/categories/${catA.id}`),
        b.owner.get(`/products/${productA.id}`),
        b.owner.get(`/assets/${assetA.id}`),
        b.owner.get(`/resources/${resourceA.id}`),
        b.owner.put(`/categories/${catA.id}`, { name: 'Taken', inventoryModel: 'SERIALIZED' }),
        b.owner.delete(`/categories/${catA.id}/attributes/${attrs.attributes[0]!.id}`),
        b.owner.patch(`/products/${productA.id}/status`, { status: 'ARCHIVED' }),
        b.owner.delete(`/products/${productA.id}`),
        b.owner.post(`/assets/${assetA.id}/retire`, { reason: 'Sabotage' }),
        b.owner.delete(`/resources/${resourceA.id}`),
      ];
      for (const attempt of attempts) expect((await attempt).status).toBe(404);

      // …and cannot reference A's records from its own.
      const catB = await category(b.owner, 'Mine', 'SERIALIZED');
      const productB = await product(b.owner, catB.id, 'SERIALIZED');
      expect(
        (
          await b.owner.post('/products', {
            categoryId: catA.id,
            name: 'Cuckoo',
            inventoryModel: 'SERIALIZED',
          })
        ).status,
      ).toBe(422);
      expect(
        (
          await b.owner.post('/categories', {
            name: 'Child',
            inventoryModel: 'SERIALIZED',
            parentId: catA.id,
          })
        ).status,
      ).toBe(422);
      expect(
        (
          await b.owner.post('/assets', {
            productId: productA.id,
            branchId: b.main.id,
            assetTag: unique('B'),
          })
        ).status,
      ).toBe(422);
      expect(
        (
          await b.owner.post('/assets', {
            productId: productB.id,
            branchId: a.main.id,
            assetTag: unique('B'),
          })
        ).status,
      ).toBe(422);
      expect(
        (
          await b.owner.post('/inventory/receive', {
            productId: quantityA.id,
            branchId: b.main.id,
            quantity: 1,
          })
        ).status,
      ).toBe(422);
      expect(
        (
          await b.owner.put(`/products/${productB.id}/links`, {
            links: [{ type: 'ADD_ON', linkedProductId: productA.id }],
          })
        ).status,
      ).toBe(422);

      // A's data is untouched.
      expect(
        ((await a.owner.get(`/assets/${assetA.id}`)).body.data as AssetDetail).operationalStatus,
      ).toBe('AVAILABLE');

      // The same tag, SKU, and resource code can exist in two businesses.
      expect(
        (
          await b.owner.post('/assets', {
            productId: productB.id,
            branchId: b.main.id,
            assetTag: assetA.assetTag,
          })
        ).status,
      ).toBe(201);
      expect(
        (
          await b.owner.post('/products', {
            categoryId: catB.id,
            name: 'Twin',
            sku: productA.sku,
            inventoryModel: 'SERIALIZED',
          })
        ).status,
      ).toBe(201);
    });

    it('enforces isolation in the database for every new table', async () => {
      const a = await business('RLS A Rentals');
      const b = await business('RLS B Rentals');
      for (const side of [a, b]) {
        const cat = await category(side.owner, 'Things', 'SERIALIZED');
        await attribute(side.owner, cat.id, { label: 'Note', dataType: 'TEXT', scope: 'PRODUCT' });
        const serialized = await product(side.owner, cat.id, 'SERIALIZED');
        await side.owner.post(`/products/${serialized.id}/variants`, { name: 'Standard' });
        const variant = (
          (await side.owner.get(`/products/${serialized.id}`)).body.data as ProductDetail
        ).variants[0]!;
        await side.owner.post('/assets', {
          productId: serialized.id,
          variantId: variant.id,
          branchId: side.main.id,
          assetTag: unique('T'),
        });
        const counted = await product(side.owner, cat.id, 'QUANTITY');
        await side.owner.post('/inventory/receive', {
          productId: counted.id,
          branchId: side.main.id,
          quantity: 3,
        });
        await side.owner.put(`/products/${counted.id}/links`, {
          links: [{ type: 'ADD_ON', linkedProductId: serialized.id }],
        });
        const court = await product(side.owner, cat.id, 'RESOURCE');
        const resource: ResourceDetail = (
          await side.owner.post('/resources', {
            productId: court.id,
            branchId: side.main.id,
            code: unique('RC').toUpperCase(),
            name: 'Court',
          })
        ).body.data;
        await side.owner.put(`/resources/${resource.id}/schedule`, {
          windows: [{ dayOfWeek: 0, opens: '08:00', closes: '10:00', slotMinutes: 60 }],
        });
      }

      // As the application's own database role, inside A's context, with no WHERE clause at all.
      const seen = await t.appDb.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.tenant_id', ${a.tenantId}, true)`;
        const tenants = async (rows: Promise<{ tenantId: string }[]>) => [
          ...new Set((await rows).map((row) => row.tenantId)),
        ];
        return {
          categories: await tenants(tx.rentalCategory.findMany({ select: { tenantId: true } })),
          attributes: await tenants(tx.categoryAttribute.findMany({ select: { tenantId: true } })),
          products: await tenants(tx.rentalProduct.findMany({ select: { tenantId: true } })),
          variants: await tenants(tx.productVariant.findMany({ select: { tenantId: true } })),
          links: await tenants(tx.productLink.findMany({ select: { tenantId: true } })),
          assets: await tenants(tx.asset.findMany({ select: { tenantId: true } })),
          conditions: await tenants(tx.assetConditionLog.findMany({ select: { tenantId: true } })),
          balances: await tenants(tx.inventoryBalance.findMany({ select: { tenantId: true } })),
          movements: await tenants(tx.inventoryMovement.findMany({ select: { tenantId: true } })),
          resources: await tenants(tx.bookableResource.findMany({ select: { tenantId: true } })),
          schedules: await tenants(tx.resourceSchedule.findMany({ select: { tenantId: true } })),
        };
      });
      for (const [table, tenants] of Object.entries(seen)) {
        expect(tenants, table).toEqual([a.tenantId]);
      }

      // Without a tenant context the role sees nothing, and it cannot write into another tenant.
      expect(await t.appDb.rentalProduct.count()).toBe(0);
      expect(await t.appDb.asset.count()).toBe(0);
      const foreignCategory = await t.platform.rentalCategory.findFirstOrThrow({
        where: { tenantId: b.tenantId },
      });
      await expect(
        t.appDb.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT set_config('app.tenant_id', ${a.tenantId}, true)`;
          return tx.rentalProduct.create({
            data: {
              tenantId: b.tenantId,
              categoryId: foreignCategory.id,
              slug: unique('x'),
              name: 'Planted',
              inventoryModel: 'SERIALIZED',
            },
          });
        }),
      ).rejects.toThrow();
    });
  });
});
