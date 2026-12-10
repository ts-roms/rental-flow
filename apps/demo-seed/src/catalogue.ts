import type { BranchInfo, InventoryModel } from '@rentflow/types';
import {
  createAssetSchema,
  createAttributeSchema,
  createResourceSchema,
  stockReceiveSchema,
  type RentalRuleSetBody,
} from '@rentflow/validation';
import type { Team } from './accounts.js';
import type { Clock } from './clock.js';
import {
  CATEGORY_TEMPLATES,
  PRODUCTS,
  type BranchKey,
  type CategoryKey,
  type ProductKey,
  type ProductSpec,
} from './content.js';
import { SeedError, say, step } from './log.js';

export type AddOnKey = 'delivery' | 'setupCrew' | 'childSeat' | 'battery' | 'rackets';

export interface SeededUnit {
  id: string;
  label: string;
  /** Cars: the running odometer, moved on by every rental. */
  odometer: number | null;
}

export interface SeededProduct {
  spec: ProductSpec;
  id: string;
  model: InventoryModel;
  branchId: string;
  /** Assets or resources, in the order of the spec. Empty for counted stock. */
  units: SeededUnit[];
}

export interface Catalogue {
  categories: Record<CategoryKey, string>;
  products: Record<ProductKey, SeededProduct>;
  addOns: Record<AddOnKey, string>;
  branches: Record<BranchKey, BranchInfo>;
}

type RuleValues = RentalRuleSetBody['values'];

/** How each kind of thing is rented: shortest rental, deposit, late fee, cleaning time. */
const CATEGORY_RULES: Record<CategoryKey, RuleValues> = {
  cars: {
    minDurationMinutes: 240,
    depositType: 'FIXED',
    depositValue: '3000',
    lateFeeGraceMinutes: 30,
    lateFeeUnit: 'HOUR',
    lateFeeAmount: '250',
    lateFeeCap: '2500',
    cleaningMinutes: 60,
  },
  courts: {
    minDurationMinutes: 60,
    durationStepMinutes: 60,
    // Courts open earlier and close later than the shop.
    withinBusinessHours: false,
    depositType: 'NONE',
  },
  events: {
    minDurationMinutes: 240,
    depositType: 'PERCENT',
    depositValue: '20',
    lateFeeUnit: 'DAY',
    lateFeeAmount: '25',
  },
  dresses: {
    minDurationMinutes: 1440,
    depositType: 'FIXED',
    depositValue: '2000',
    lateFeeUnit: 'DAY',
    lateFeeAmount: '600',
    cleaningMinutes: 1440,
  },
  cameras: {
    minDurationMinutes: 240,
    depositType: 'FIXED',
    depositValue: '5000',
    lateFeeGraceMinutes: 30,
    lateFeeUnit: 'HOUR',
    lateFeeAmount: '200',
    lateFeeCap: '3000',
  },
};

const MODEL_OF: Record<CategoryKey, InventoryModel> = {
  cars: 'SERIALIZED',
  courts: 'RESOURCE',
  events: 'QUANTITY',
  dresses: 'SERIALIZED',
  cameras: 'SERIALIZED',
};

/**
 * Categories from the product's own templates, products with their attributes,
 * assets, courts and counted stock, then everything about price: rates, peak
 * and weekend pricing, discounts, add-ons, deposits and late fees.
 */
export async function setUpCatalogue(
  team: Team,
  branches: Record<BranchKey, BranchInfo>,
  clock: Clock,
): Promise<Catalogue> {
  const owner = team.owner.api;
  const stockroom = team.staff.inventory.api;

  // --- Categories ------------------------------------------------------------------
  const categories = {} as Record<CategoryKey, string>;
  for (const [key, templateKey] of Object.entries(CATEGORY_TEMPLATES) as [CategoryKey, string][]) {
    const category = await step(`Adding the ${key} category`, () =>
      owner.categories.createFromTemplate({ templateKey }),
    );
    if (category.inventoryModel !== MODEL_OF[key]) {
      throw new SeedError(`The ${templateKey} template is no longer ${MODEL_OF[key]}.`);
    }
    categories[key] = category.id;
  }
  // Two attributes of the business's own, next to the ones the templates bring.
  await step('Adding a custom attribute to event equipment', () =>
    owner.categories.attributes.create(
      categories.events,
      createAttributeSchema.parse({
        label: 'Material',
        dataType: 'TEXT',
        scope: 'PRODUCT',
        helpText: 'What the item is made of, for customers who ask.',
      }),
    ),
  );
  await step('Adding a custom attribute to cars', () =>
    owner.categories.attributes.create(
      categories.cars,
      createAttributeSchema.parse({
        label: 'Body colour',
        dataType: 'SELECT',
        scope: 'ASSET',
        options: ['White', 'Silver', 'Black', 'Red', 'Blue'],
      }),
    ),
  );
  const MATERIAL: Partial<Record<ProductKey, string>> = {
    chairs: 'Polypropylene',
    tables: 'HDPE top, powder-coated steel legs',
    tent: 'Polyester canopy, steel frame',
  };
  const COLOURS = ['White', 'Silver', 'Black', 'Red', 'Blue'];

  // --- Products and what there is of each ----------------------------------------------
  const products = {} as Record<ProductKey, SeededProduct>;
  let carNumber = 0;
  for (const spec of PRODUCTS) {
    const model = MODEL_OF[spec.category];
    const branchId = branches[spec.branch].id;
    const material = MATERIAL[spec.key];
    const product = await step(`Adding ${spec.name}`, () =>
      owner.products.create({
        categoryId: categories[spec.category],
        name: spec.name,
        sku: spec.sku,
        description: spec.description,
        inventoryModel: model,
        replacementValue: spec.replacementValue,
        attributes: { ...spec.attributes, ...(material ? { material } : {}) },
      }),
    );
    await step(`Pricing ${spec.name}`, () =>
      owner.pricing.replaceRates(product.id, { rates: spec.rates }),
    );
    await step(`Activating ${spec.name}`, () =>
      owner.products.updateStatus(product.id, { status: 'ACTIVE' }),
    );

    const units: SeededUnit[] = [];
    for (const unit of spec.units ?? []) {
      if (model === 'RESOURCE') {
        const resource = await step(`Adding ${unit.code}`, () =>
          stockroom.resources.create(
            createResourceSchema.parse({
              productId: product.id,
              branchId,
              code: unit.code,
              name: unit.name ?? unit.code,
              capacity: 1,
              attributes: unit.attributes,
            }),
          ),
        );
        // Open 6 AM to 10 PM every day, in one-hour slots.
        await stockroom.resources.setSchedule(resource.id, {
          windows: [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
            dayOfWeek,
            opens: '06:00',
            closes: '22:00',
            slotMinutes: 60,
          })),
        });
        units.push({ id: resource.id, label: resource.name, odometer: null });
      } else {
        const isCar = spec.category === 'cars';
        const asset = await step(`Registering ${unit.code}`, () =>
          stockroom.assets.create(
            createAssetSchema.parse({
              productId: product.id,
              branchId,
              assetTag: unit.code,
              condition: unit.condition ?? 'GOOD',
              purchaseDate: clock.date(-(400 + units.length * 45)),
              attributes: {
                ...unit.attributes,
                ...(isCar ? { body_colour: COLOURS[carNumber % COLOURS.length] ?? 'White' } : {}),
              },
            }),
          ),
        );
        if (isCar) carNumber += 1;
        units.push({ id: asset.id, label: asset.assetTag, odometer: unit.odometer ?? null });
      }
    }
    if (spec.stock !== undefined) {
      await step(`Receiving stock of ${spec.name}`, () =>
        stockroom.inventory.receive(
          stockReceiveSchema.parse({
            productId: product.id,
            branchId,
            quantity: spec.stock!,
            reason: 'Opening stock',
          }),
        ),
      );
    }
    products[spec.key] = { spec, id: product.id, model, branchId, units };
  }

  // --- When and how things can be rented ---------------------------------------------------
  await step('Saving the rental rules of the business', () =>
    owner.rentalRules.save({
      values: {
        minDurationMinutes: 60,
        maxAdvanceDays: 180,
        withinBusinessHours: true,
        depositType: 'NONE',
        lateFeeGraceMinutes: 30,
        lateFeeUnit: 'HOUR',
        lateFeeAmount: '100',
        extensionAllowed: true,
        cancellationTiers: [
          { hoursBefore: 72, refundPercent: 100 },
          { hoursBefore: 24, refundPercent: 50 },
          { hoursBefore: 0, refundPercent: 0 },
        ],
      },
    }),
  );
  for (const [key, values] of Object.entries(CATEGORY_RULES) as [CategoryKey, RuleValues][]) {
    await step(`Saving the rental rules for ${key}`, () =>
      owner.rentalRules.save({ categoryId: categories[key], values }),
    );
  }
  await step('Adding a blackout for the stock count', () =>
    owner.rentalRules.blackouts.create({
      startDate: clock.date(40),
      endDate: clock.date(41),
      reason: 'Annual inventory count and dry cleaning',
      categoryId: categories.dresses,
    }),
  );

  // --- Pricing rules -------------------------------------------------------------------------
  const rules = [
    {
      name: 'Weeknight peak hours',
      type: 'PEAK' as const,
      categoryId: categories.courts,
      conditions: { daysOfWeek: [0, 1, 2, 3, 4], startTime: '17:00', endTime: '22:00' },
      adjustmentPercent: '25',
      priority: 20,
    },
    {
      name: 'Weekday morning off-peak',
      type: 'OFF_PEAK' as const,
      categoryId: categories.courts,
      conditions: { daysOfWeek: [0, 1, 2, 3, 4], startTime: '06:00', endTime: '12:00' },
      adjustmentPercent: '-20',
      priority: 20,
    },
    {
      name: 'Weekend rate',
      type: 'WEEKEND' as const,
      categoryId: categories.courts,
      conditions: { daysOfWeek: [5, 6] },
      adjustmentPercent: '15',
      priority: 10,
    },
    {
      name: 'Long-term rental (14 days or more)',
      type: 'LONG_TERM' as const,
      categoryId: categories.cars,
      conditions: { minDurationMinutes: 20_160 },
      adjustmentPercent: '-10',
      priority: 5,
    },
    {
      name: 'Suki (regular customer) discount',
      type: 'CUSTOMER' as const,
      conditions: { customerTag: 'suki' },
      adjustmentPercent: '-5',
      priority: 1,
    },
  ];
  for (const rule of rules) {
    await step(`Adding the pricing rule "${rule.name}"`, () => owner.pricing.rules.create(rule));
  }

  // --- Add-ons and discount codes -----------------------------------------------------------
  const addOn = async (
    key: AddOnKey,
    body: Parameters<typeof owner.pricing.addOns.create>[0],
  ): Promise<[AddOnKey, string]> => [
    key,
    (await step(`Adding the add-on "${body.name}"`, () => owner.pricing.addOns.create(body))).id,
  ];
  const addOns = Object.fromEntries([
    await addOn('delivery', {
      name: 'Delivery and pick-up (Metro Manila)',
      description: 'We bring the items to your venue and collect them after the event.',
      pricingType: 'FLAT',
      amount: '800',
      categoryId: categories.events,
    }),
    await addOn('setupCrew', {
      name: 'Setup and teardown crew',
      description: 'Two crew members set up before the event and pack up afterwards.',
      pricingType: 'FLAT',
      amount: '1500',
      categoryId: categories.events,
    }),
    await addOn('childSeat', {
      name: 'Child seat',
      description: 'Forward-facing child seat for ages 1 to 4.',
      pricingType: 'PER_DAY',
      amount: '150',
      categoryId: categories.cars,
    }),
    await addOn('battery', {
      name: 'Extra battery pack',
      description: 'Two more batteries with a dual charger.',
      pricingType: 'PER_DAY',
      amount: '100',
      categoryId: categories.cameras,
    }),
    await addOn('rackets', {
      name: 'Racket set',
      description: 'Two rackets and a tube of three shuttlecocks.',
      pricingType: 'FLAT',
      amount: '150',
      productId: products.badminton.id,
    }),
  ]) as Record<AddOnKey, string>;

  const codes = [
    {
      code: 'WELCOME10',
      description: '10% off a first booking.',
      type: 'PERCENT' as const,
      value: '10',
      maxUses: 500,
    },
    {
      code: 'FIESTA500',
      description: 'PHP 500 off bookings of PHP 5,000 or more.',
      type: 'FIXED' as const,
      value: '500',
      minSubtotal: '5000',
    },
    {
      code: 'OPENING15',
      description: 'Opening promotion. Ended.',
      type: 'PERCENT' as const,
      value: '15',
      validFrom: clock.at(-120).toISOString(),
      validTo: clock.at(-60).toISOString(),
    },
  ];
  for (const code of codes) {
    await step(`Adding the discount code ${code.code}`, () =>
      owner.pricing.discountCodes.create(code),
    );
  }

  const unitCount = Object.values(products).reduce((sum, product) => sum + product.units.length, 0);
  say(
    `  ${Object.keys(categories).length} categories, ${PRODUCTS.length} products, ${unitCount} assets and courts, counted stock of 3 products.`,
  );
  say(
    `  Rates, ${rules.length} pricing rules, ${Object.keys(addOns).length} add-ons, ${codes.length} discount codes, deposits and late fees.`,
  );
  return { categories, products, addOns, branches };
}
