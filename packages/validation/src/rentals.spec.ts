import { describe, expect, it } from 'vitest';
import {
  checkInSchema,
  checkOutSchema,
  contractTemplateSchema,
  customerDocumentSchema,
  rentalChargeSchema,
  rentalQuerySchema,
  readingsSchema,
  uploadRequestSchema,
} from './rentals.js';

const ID = '01a2589b-5a14-7598-afdf-e67df8d0a33d';
const OTHER = '01a2589a-f840-7b7c-b00d-e42c091f7246';
/** Where the problems are, each place once. */
const paths = (result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) =>
  result.success ? [] : [...new Set(result.error!.issues.map((issue) => issue.path.join('.')))];

describe('upload requests', () => {
  const base = { fileName: 'photo.jpg', mimeType: 'image/jpeg', sizeBytes: 2048 };

  it('ties a file to a booking or to a customer, by kind', () => {
    expect(
      uploadRequestSchema.safeParse({ ...base, kind: 'INSPECTION_PHOTO', bookingId: ID }).success,
    ).toBe(true);
    expect(
      uploadRequestSchema.safeParse({ ...base, kind: 'CUSTOMER_DOCUMENT', customerId: ID }).success,
    ).toBe(true);
    expect(paths(uploadRequestSchema.safeParse({ ...base, kind: 'INSPECTION_PHOTO' }))).toEqual([
      'bookingId',
    ]);
    expect(
      paths(uploadRequestSchema.safeParse({ ...base, kind: 'CUSTOMER_DOCUMENT', bookingId: ID })),
    ).toEqual(['customerId', 'bookingId']);
    expect(
      paths(
        uploadRequestSchema.safeParse({
          ...base,
          kind: 'BOOKING_ATTACHMENT',
          bookingId: ID,
          customerId: OTHER,
        }),
      ),
    ).toEqual(['customerId']);
  });

  it('accepts only pictures and PDFs, and pictures only for photographs', () => {
    const attach = { ...base, kind: 'BOOKING_ATTACHMENT', bookingId: ID };
    expect(uploadRequestSchema.safeParse({ ...attach, mimeType: 'application/pdf' }).success).toBe(
      true,
    );
    for (const mimeType of ['text/html', 'image/svg+xml', 'application/zip']) {
      expect(paths(uploadRequestSchema.safeParse({ ...attach, mimeType }))).toEqual(['mimeType']);
    }
    expect(
      paths(
        uploadRequestSchema.safeParse({
          ...base,
          kind: 'INSPECTION_PHOTO',
          bookingId: ID,
          mimeType: 'application/pdf',
        }),
      ),
    ).toEqual(['mimeType']);
  });

  it('refuses empty files and names that look like paths', () => {
    const attach = { ...base, kind: 'BOOKING_ATTACHMENT', bookingId: ID };
    expect(paths(uploadRequestSchema.safeParse({ ...attach, sizeBytes: 0 }))).toEqual([
      'sizeBytes',
    ]);
    for (const fileName of ['../secret.png', 'a\\b.png', 'line\nbreak.png', '']) {
      expect(paths(uploadRequestSchema.safeParse({ ...attach, fileName }))).toEqual(['fileName']);
    }
  });
});

describe('customer documents', () => {
  it('keeps only a short reminder of the number, and real dates', () => {
    const base = { documentId: ID, type: 'PASSPORT' };
    expect(customerDocumentSchema.parse(base)).toMatchObject({
      label: '',
      referenceHint: '',
      expiresOn: null,
    });
    expect(
      paths(customerDocumentSchema.safeParse({ ...base, referenceHint: 'P1234567890' })),
    ).toEqual(['referenceHint']);
    expect(paths(customerDocumentSchema.safeParse({ ...base, expiresOn: '2027-02-30' }))).toEqual([
      'expiresOn',
    ]);
  });
});

describe('agreement wording', () => {
  it('needs a name and enough text', () => {
    expect(paths(contractTemplateSchema.safeParse({ name: '', body: 'short' }))).toEqual([
      'name',
      'body',
    ]);
    expect(contractTemplateSchema.safeParse({ name: 'Ours', body: 'x'.repeat(60) }).success).toBe(
      true,
    );
    expect(
      paths(contractTemplateSchema.safeParse({ name: 'Ours', body: 'x'.repeat(20_001) })),
    ).toEqual(['body']);
  });
});

describe('hand-over', () => {
  it('fills in what was left out', () => {
    expect(checkOutSchema.parse({ bookingId: ID })).toEqual({
      bookingId: ID,
      withoutContract: false,
      withoutPayment: false,
      notes: '',
      units: [],
    });
    const parsed = checkOutSchema.parse({ bookingId: ID, units: [{ allocationId: OTHER }] });
    expect(parsed.units[0]).toEqual({
      allocationId: OTHER,
      readings: {},
      checklist: [],
      photoIds: [],
      notes: '',
    });
  });

  it('refuses a unit or a photograph listed twice, and impossible readings', () => {
    expect(
      paths(
        checkOutSchema.safeParse({
          bookingId: ID,
          units: [{ allocationId: OTHER }, { allocationId: OTHER }],
        }),
      ),
    ).toEqual(['units']);
    expect(
      paths(
        checkOutSchema.safeParse({
          bookingId: ID,
          units: [{ allocationId: OTHER, photoIds: [ID, ID] }],
        }),
      ),
    ).toEqual(['units.0.photoIds']);
    expect(paths(readingsSchema.safeParse({ fuelPercent: 101 }))).toEqual(['fuelPercent']);
    expect(paths(readingsSchema.safeParse({ odometer: -1 }))).toEqual(['odometer']);
    expect(paths(readingsSchema.safeParse({ odometer: 12.5 }))).toEqual(['odometer']);
  });
});

describe('return', () => {
  const item = { rentalItemId: ID };

  it('fills in what was left out', () => {
    expect(checkInSchema.parse({ items: [item] })).toEqual({
      notes: '',
      waiveLateFee: false,
      waiveReason: '',
      items: [
        {
          rentalItemId: ID,
          readings: {},
          checklist: [],
          photoIds: [],
          notes: '',
          quantityDamaged: 0,
          quantityMissing: 0,
          missingCharge: null,
          damages: [],
          assetStatus: 'AVAILABLE',
        },
      ],
    });
  });

  it('needs something to return, each item once, and a reason to waive', () => {
    expect(paths(checkInSchema.safeParse({ items: [] }))).toEqual(['items']);
    expect(paths(checkInSchema.safeParse({ items: [item, item] }))).toEqual(['items']);
    expect(paths(checkInSchema.safeParse({ items: [item], waiveLateFee: true }))).toEqual([
      'waiveReason',
    ]);
    expect(
      checkInSchema.safeParse({ items: [item], waiveLateFee: true, waiveReason: 'Storm' }).success,
    ).toBe(true);
  });

  it('takes money as exact text, never negative or zero where it is a charge', () => {
    const withDamage = (damage: object) => ({
      items: [{ ...item, damages: [{ severity: 'MINOR', description: 'Scratch', ...damage }] }],
    });
    expect(checkInSchema.safeParse(withDamage({ chargeAmount: '250.50' })).success).toBe(true);
    expect(checkInSchema.safeParse(withDamage({ estimatedCost: '0' })).success).toBe(true);
    for (const chargeAmount of ['0', '-5', '1.234', '1e3', 'abc']) {
      expect(paths(checkInSchema.safeParse(withDamage({ chargeAmount })))).toEqual([
        'items.0.damages.0.chargeAmount',
      ]);
    }
    expect(
      paths(checkInSchema.safeParse({ items: [{ ...item, assetStatus: 'RETIRED' }] })),
    ).toEqual(['items.0.assetStatus']);
  });
});

describe('charges and the rental list', () => {
  it('needs a description and a positive amount', () => {
    expect(
      paths(rentalChargeSchema.safeParse({ type: 'SERVICE', description: 'x', amount: '0.00' })),
    ).toEqual(['description', 'amount']);
    // Late fees and extensions are worked out by the system, never typed in.
    expect(
      paths(rentalChargeSchema.safeParse({ type: 'LATE_FEE', description: 'Late', amount: '5' })),
    ).toEqual(['type']);
  });

  it('reads the overdue filter from the query string', () => {
    expect(rentalQuerySchema.parse({ overdue: 'true' }).overdue).toBe(true);
    expect(rentalQuerySchema.parse({ overdue: 'false' }).overdue).toBe(false);
    expect(rentalQuerySchema.parse({}).overdue).toBeUndefined();
    expect(paths(rentalQuerySchema.safeParse({ status: 'OVERDUE' }))).toEqual(['status']);
  });
});
