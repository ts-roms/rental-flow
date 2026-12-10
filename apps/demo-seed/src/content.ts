/**
 * What the demo business is: its people, its customers and what it rents.
 *
 * Everything here is invented. Names are common Filipino names in made-up
 * combinations, phone numbers use the 555 block, plate numbers and tax numbers
 * are placeholders, and every address is on a reserved test domain.
 */
import type { SystemRoleKey } from '@rentflow/types';

export type BranchKey = 'main' | 'second';

export const BRANCHES: Record<
  BranchKey,
  {
    code: string;
    name: string;
    phone: string;
    addressLine: string;
    city: string;
    postalCode: string;
  }
> = {
  main: {
    code: 'QC',
    name: 'Quezon City (Main)',
    phone: '(02) 8555 0100',
    addressLine: '123 Sampaguita Street, Barangay Demo',
    city: 'Quezon City',
    postalCode: '1100',
  },
  second: {
    code: 'MKT',
    name: 'Makati',
    phone: '(02) 8555 0150',
    addressLine: '45 Kalayaan Avenue, Barangay Demo',
    city: 'Makati',
    postalCode: '1200',
  },
};

export type StaffKey =
  'admin' | 'managerMain' | 'managerSecond' | 'cashier' | 'inventory' | 'frontDesk';

export interface StaffMember {
  key: StaffKey;
  mailbox: string;
  firstName: string;
  lastName: string;
  role: SystemRoleKey;
  /** The branch this person is limited to. Left out: every branch. */
  branch?: BranchKey;
}

export const OWNER = { mailbox: 'owner', firstName: 'Ramon', lastName: 'Dela Cruz' };

export const STAFF: readonly StaffMember[] = [
  { key: 'admin', mailbox: 'admin', firstName: 'Katrina', lastName: 'Reyes', role: 'TENANT_ADMIN' },
  {
    key: 'managerMain',
    mailbox: 'manager.qc',
    firstName: 'Jose',
    lastName: 'Mendoza',
    role: 'BRANCH_MANAGER',
    branch: 'main',
  },
  {
    key: 'managerSecond',
    mailbox: 'manager.makati',
    firstName: 'Liza',
    lastName: 'Navarro',
    role: 'BRANCH_MANAGER',
    branch: 'second',
  },
  { key: 'cashier', mailbox: 'cashier', firstName: 'Paolo', lastName: 'Garcia', role: 'CASHIER' },
  {
    key: 'inventory',
    mailbox: 'inventory',
    firstName: 'Marites',
    lastName: 'Aquino',
    role: 'INVENTORY_MANAGER',
  },
  { key: 'frontDesk', mailbox: 'frontdesk', firstName: 'Jun', lastName: 'Bautista', role: 'STAFF' },
];

/** The customer who signs up on the public site and books online. */
export const PORTAL_CUSTOMER = {
  mailbox: 'andrea.villanueva',
  firstName: 'Andrea',
  lastName: 'Villanueva',
  phone: '0917 555 0142',
};

export interface CustomerSpec {
  firstName: string;
  lastName?: string;
  companyName?: string;
  mailbox?: string;
  phone: string;
  /** "suki": a regular, who gets the loyalty price. */
  groupTag?: string;
  notes?: string;
  blocked?: boolean;
  /** How many days ago the business first met this customer. */
  sinceDays: number;
}

export const CUSTOMERS: readonly CustomerSpec[] = [
  {
    firstName: 'Maria',
    lastName: 'Santos',
    mailbox: 'maria.santos',
    phone: '0917 555 0101',
    groupTag: 'suki',
    sinceDays: 112,
  },
  {
    firstName: 'Juan Miguel',
    lastName: 'Reyes',
    mailbox: 'jm.reyes',
    phone: '0918 555 0102',
    sinceDays: 110,
  },
  { firstName: 'Cristina', lastName: 'Bautista', phone: '0919 555 0103', sinceDays: 108 },
  {
    firstName: 'Roberto',
    lastName: 'Villanueva',
    mailbox: 'roberto.v',
    phone: '0920 555 0104',
    groupTag: 'suki',
    sinceDays: 106,
  },
  {
    firstName: 'Angelica',
    lastName: 'Ramos',
    mailbox: 'angelica.ramos',
    phone: '0921 555 0105',
    sinceDays: 88,
  },
  { firstName: 'Mark Anthony', lastName: 'Gonzales', phone: '0922 555 0106', sinceDays: 85 },
  {
    firstName: 'Jocelyn',
    lastName: 'Fernandez',
    mailbox: 'jocelyn.f',
    phone: '0923 555 0107',
    sinceDays: 81,
  },
  {
    firstName: 'Ernesto',
    lastName: 'Castillo',
    phone: '0925 555 0108',
    notes: 'Prefers pick-up before 9 AM.',
    sinceDays: 77,
  },
  {
    firstName: 'Lourdes',
    lastName: 'Pascual',
    companyName: 'Bayanihan Events Co.',
    mailbox: 'bookings.bayanihan',
    phone: '(02) 8555 0109',
    groupTag: 'suki',
    notes: 'Corporate account. Send statements to the events desk.',
    sinceDays: 111,
  },
  {
    firstName: 'Carlo',
    lastName: 'Domingo',
    mailbox: 'carlo.domingo',
    phone: '0926 555 0110',
    sinceDays: 70,
  },
  { firstName: 'Rowena', lastName: 'Aguilar', phone: '0927 555 0111', sinceDays: 64 },
  {
    firstName: 'Benjie',
    lastName: 'Soriano',
    companyName: 'Lakbay Tours and Travel',
    mailbox: 'ops.lakbay',
    phone: '(02) 8555 0112',
    groupTag: 'suki',
    sinceDays: 109,
  },
  {
    firstName: 'Katherine',
    lastName: 'Lim',
    mailbox: 'kat.lim',
    phone: '0928 555 0113',
    sinceDays: 58,
  },
  { firstName: 'Dennis', lastName: 'Mercado', phone: '0929 555 0114', sinceDays: 49 },
  {
    firstName: 'Nena',
    lastName: 'Salvador',
    companyName: 'Kusina ni Aling Nena Catering',
    mailbox: 'orders.alingnena',
    phone: '(02) 8555 0115',
    sinceDays: 73,
  },
  {
    firstName: 'Patricia',
    lastName: 'Navarro',
    mailbox: 'pat.navarro',
    phone: '0930 555 0116',
    sinceDays: 36,
  },
  { firstName: 'Gilbert', lastName: 'Tolentino', phone: '0931 555 0117', sinceDays: 22 },
  {
    firstName: 'Sheila',
    lastName: 'Manalo',
    mailbox: 'sheila.manalo',
    phone: '0932 555 0118',
    sinceDays: 12,
  },
  {
    firstName: 'Rodel',
    lastName: 'Ocampo',
    phone: '0933 555 0119',
    notes: 'Returned a van two days late without notice and did not settle the late fee.',
    blocked: true,
    sinceDays: 80,
  },
];

// --- What is rented ----------------------------------------------------------------------

export type CategoryKey = 'cars' | 'courts' | 'events' | 'dresses' | 'cameras';

/** The ready-made category each one starts from (apps/api category templates). */
export const CATEGORY_TEMPLATES: Record<CategoryKey, string> = {
  cars: 'car',
  courts: 'sports-court',
  events: 'event-equipment',
  dresses: 'dress',
  cameras: 'camera',
};

export type ProductKey =
  | 'vios'
  | 'innova'
  | 'hiace'
  | 'badminton'
  | 'basketball'
  | 'chairs'
  | 'tables'
  | 'tent'
  | 'terno'
  | 'barong'
  | 'a7'
  | 'lens';

type Attributes = Record<string, string | number | boolean>;

export interface UnitSpec {
  /** The asset tag, or the resource code. */
  code: string;
  /** Resources only. */
  name?: string;
  attributes: Attributes;
  condition?: 'NEW' | 'EXCELLENT' | 'GOOD' | 'FAIR';
  /** Cars: the odometer reading the demo starts from. */
  odometer?: number;
}

export interface ProductSpec {
  key: ProductKey;
  category: CategoryKey;
  branch: BranchKey;
  name: string;
  sku: string;
  description: string;
  replacementValue: string | null;
  attributes: Attributes;
  rates: { unit: 'HOUR' | 'DAY' | 'WEEK'; amount: string }[];
  /** Assets or resources, one by one. */
  units?: UnitSpec[];
  /** Counted stock. */
  stock?: number;
  /** Hours the demo leaves between two rentals of the same unit. Covers the cleaning time. */
  gapHours: number;
}

const car = (plate: string, mileage: number, condition: UnitSpec['condition'] = 'GOOD') => ({
  attributes: { plate_number: plate, mileage },
  condition,
  odometer: mileage,
});

export const PRODUCTS: readonly ProductSpec[] = [
  {
    key: 'vios',
    category: 'cars',
    branch: 'main',
    name: 'Toyota Vios 1.3 XLE',
    sku: 'CAR-VIOS',
    description:
      'A fuel-efficient five-seater sedan with automatic transmission. Good for city driving and weekend trips. Self-drive, with comprehensive insurance.',
    replacementValue: '780000',
    attributes: {
      make: 'Toyota',
      model: 'Vios 1.3 XLE',
      year: 2023,
      transmission: 'Automatic',
      fuel_type: 'Gasoline',
      seats: 5,
    },
    rates: [
      { unit: 'HOUR', amount: '350' },
      { unit: 'DAY', amount: '2200' },
      { unit: 'WEEK', amount: '13200' },
    ],
    units: [
      { code: 'VIOS-01', ...car('DEMO 1001', 21450, 'EXCELLENT') },
      { code: 'VIOS-02', ...car('DEMO 1002', 34820) },
      { code: 'VIOS-03', ...car('DEMO 1003', 28110) },
    ],
    gapHours: 4,
  },
  {
    key: 'innova',
    category: 'cars',
    branch: 'main',
    name: 'Toyota Innova 2.8 E',
    sku: 'CAR-INNOVA',
    description:
      'A seven-seater diesel MPV with room for luggage. The family choice for out-of-town trips.',
    replacementValue: '1250000',
    attributes: {
      make: 'Toyota',
      model: 'Innova 2.8 E',
      year: 2022,
      transmission: 'Automatic',
      fuel_type: 'Diesel',
      seats: 7,
    },
    rates: [
      { unit: 'HOUR', amount: '500' },
      { unit: 'DAY', amount: '3500' },
      { unit: 'WEEK', amount: '21000' },
    ],
    units: [
      { code: 'INNOVA-01', ...car('DEMO 2001', 41200) },
      { code: 'INNOVA-02', ...car('DEMO 2002', 18760, 'EXCELLENT') },
    ],
    gapHours: 4,
  },
  {
    key: 'hiace',
    category: 'cars',
    branch: 'second',
    name: 'Toyota Hiace Commuter',
    sku: 'CAR-HIACE',
    description: 'A fifteen-seater van for company outings, airport transfers and group tours.',
    replacementValue: '1650000',
    attributes: {
      make: 'Toyota',
      model: 'Hiace Commuter 3.0',
      year: 2021,
      transmission: 'Manual',
      fuel_type: 'Diesel',
      seats: 15,
    },
    rates: [
      { unit: 'HOUR', amount: '650' },
      { unit: 'DAY', amount: '4500' },
      { unit: 'WEEK', amount: '27000' },
    ],
    units: [
      { code: 'HIACE-01', ...car('DEMO 3001', 62340) },
      { code: 'HIACE-02', ...car('DEMO 3002', 47900) },
    ],
    gapHours: 4,
  },
  {
    key: 'badminton',
    category: 'courts',
    branch: 'second',
    name: 'Badminton Court',
    sku: 'CRT-BADMINTON',
    description:
      'Indoor badminton court with synthetic flooring and LED lighting. Booked by the hour; rackets and shuttlecocks can be added.',
    replacementValue: null,
    attributes: { sport: 'Badminton', indoor: true },
    rates: [{ unit: 'HOUR', amount: '350' }],
    units: [
      {
        code: 'BC-1',
        name: 'Badminton Court 1',
        attributes: { surface: 'Synthetic', lighting: true },
      },
      {
        code: 'BC-2',
        name: 'Badminton Court 2',
        attributes: { surface: 'Synthetic', lighting: true },
      },
      {
        code: 'BC-3',
        name: 'Badminton Court 3',
        attributes: { surface: 'Synthetic', lighting: true },
      },
    ],
    gapHours: 0,
  },
  {
    key: 'basketball',
    category: 'courts',
    branch: 'second',
    name: 'Basketball Court (Full Court)',
    sku: 'CRT-BASKETBALL',
    description:
      'Covered full-size basketball court with hardwood flooring, scoreboard and bleachers. Booked by the hour.',
    replacementValue: null,
    attributes: { sport: 'Basketball', indoor: true },
    rates: [{ unit: 'HOUR', amount: '1200' }],
    units: [
      {
        code: 'BB-1',
        name: 'Basketball Court',
        attributes: { surface: 'Hardwood', lighting: true },
      },
    ],
    gapHours: 0,
  },
  {
    key: 'chairs',
    category: 'events',
    branch: 'main',
    name: 'Monobloc Chair (White)',
    sku: 'EVT-CHAIR',
    description: 'Stackable white monobloc chair. Rented per piece, per day.',
    replacementValue: '350',
    attributes: { dimensions: '45 x 42 x 85 cm' },
    rates: [{ unit: 'DAY', amount: '12' }],
    stock: 400,
    gapHours: 0,
  },
  {
    key: 'tables',
    category: 'events',
    branch: 'main',
    name: 'Folding Table, 6 ft',
    sku: 'EVT-TABLE',
    description: 'Six-foot rectangular folding table that seats eight. Rented per piece, per day.',
    replacementValue: '2800',
    attributes: { dimensions: '183 x 76 x 74 cm' },
    rates: [{ unit: 'DAY', amount: '150' }],
    stock: 50,
    gapHours: 0,
  },
  {
    key: 'tent',
    category: 'events',
    branch: 'main',
    name: 'Party Tent, 10 x 10 ft',
    sku: 'EVT-TENT',
    description:
      'White canopy tent with steel frame. Covers about two round tables. Setup service available.',
    replacementValue: '18000',
    attributes: { type: 'Tent', dimensions: '10 x 10 ft', setup_service_available: true },
    rates: [{ unit: 'DAY', amount: '1500' }],
    stock: 10,
    gapHours: 0,
  },
  {
    key: 'terno',
    category: 'dresses',
    branch: 'main',
    name: 'Filipiniana Terno Gown (Ivory)',
    sku: 'DRS-TERNO',
    description:
      'Ivory terno gown with hand-embroidered butterfly sleeves. For weddings, debuts and formal events.',
    replacementValue: '45000',
    attributes: {
      designer: 'House of Demo',
      garment_type: 'Gown',
      color: 'Ivory',
      cleaning_requirements: 'Dry clean only',
      fitting_appointment_needed: true,
    },
    rates: [{ unit: 'DAY', amount: '1800' }],
    units: [
      {
        code: 'TERNO-S',
        attributes: { size: 'S', bust: 84, waist: 66, hips: 90, length: 150 },
        condition: 'EXCELLENT',
      },
      {
        code: 'TERNO-M',
        attributes: { size: 'M', bust: 90, waist: 72, hips: 96, length: 152 },
        condition: 'EXCELLENT',
      },
    ],
    gapHours: 48,
  },
  {
    key: 'barong',
    category: 'dresses',
    branch: 'main',
    name: 'Barong Tagalog (Piña)',
    sku: 'DRS-BARONG',
    description: 'Hand-embroidered piña barong for weddings and formal occasions.',
    replacementValue: '22000',
    attributes: {
      designer: 'House of Demo',
      garment_type: 'Barong',
      color: 'Natural',
      cleaning_requirements: 'Dry clean only',
      fitting_appointment_needed: false,
    },
    rates: [{ unit: 'DAY', amount: '900' }],
    units: [
      { code: 'BARONG-M', attributes: { size: 'M' } },
      { code: 'BARONG-L', attributes: { size: 'L' } },
      { code: 'BARONG-XL', attributes: { size: 'XL' } },
    ],
    gapHours: 48,
  },
  {
    key: 'a7',
    category: 'cameras',
    branch: 'second',
    name: 'Sony A7 IV Body',
    sku: 'CAM-A7IV',
    description:
      'Full-frame mirrorless camera body, 33 MP, 4K 60p. Comes with two batteries, charger and a 64 GB card.',
    replacementValue: '135000',
    attributes: {
      brand: 'Sony',
      type: 'Camera body',
      mount: 'Sony E',
      included_accessories: '2 batteries, charger, 64 GB SD card, strap',
    },
    rates: [
      { unit: 'HOUR', amount: '300' },
      { unit: 'DAY', amount: '1800' },
    ],
    units: [
      { code: 'A7IV-01', attributes: { shutter_count: 18240 }, condition: 'EXCELLENT' },
      { code: 'A7IV-02', attributes: { shutter_count: 41075 } },
    ],
    gapHours: 3,
  },
  {
    key: 'lens',
    category: 'cameras',
    branch: 'second',
    name: 'Sony FE 24-70mm f/2.8 GM II',
    sku: 'CAM-2470GM',
    description: 'Standard zoom lens for events and portraits. Comes with hood, caps and pouch.',
    replacementValue: '118000',
    attributes: {
      brand: 'Sony',
      type: 'Lens',
      mount: 'Sony E',
      included_accessories: 'Hood, front and rear caps, pouch',
    },
    rates: [
      { unit: 'HOUR', amount: '200' },
      { unit: 'DAY', amount: '1200' },
    ],
    units: [
      { code: 'GM2470-01', attributes: {}, condition: 'EXCELLENT' },
      { code: 'GM2470-02', attributes: {} },
    ],
    gapHours: 3,
  },
];

export const BUSINESS_PROFILE = {
  legalName: 'Demo Rentals Trading Inc.',
  contactPhone: '(02) 8555 0100',
  addressLine: BRANCHES.main.addressLine,
  city: BRANCHES.main.city,
  province: 'Metro Manila',
  postalCode: BRANCHES.main.postalCode,
  country: 'PH',
  taxRegistrationNo: '000-000-000-000',
  taxRate: '12',
  taxInclusive: true,
  bookingPolicy:
    'Bookings are confirmed once the security deposit or a down payment has been received. A valid government ID is needed at pick-up; vehicle rentals also need a valid driver’s licence.',
  rentalPolicy:
    'Items must be returned on time and in the condition they were released. Late returns are charged per hour or per day depending on the item. Damage and missing parts are charged against the security deposit.',
  cancellationPolicy:
    'Cancel at least 72 hours before the rental starts for a full refund, or at least 24 hours before for a 50% refund. Later cancellations are not refunded.',
} as const;

export const STOREFRONT = {
  tagline: 'Cars, courts, party needs and more. Book online in minutes.',
  about:
    'Demo Rentals is a one-stop rental shop with branches in Quezon City and Makati. We rent out self-drive cars and vans, sports courts by the hour, tables, chairs and tents for parties, formal wear, and camera gear. This is a demonstration business: nothing here can really be rented.',
  paymentInstructions:
    'Pay at the branch in cash, or by bank transfer or GCash using the details on your booking email. Send the reference number so we can confirm your payment.',
} as const;

export const CONTRACT_TEMPLATE = {
  name: 'Standard rental agreement',
  body: [
    'RENTAL AGREEMENT',
    '',
    'This agreement is between Demo Rentals Trading Inc. (the "Owner") and the customer named on this booking (the "Renter").',
    '',
    '1. The Renter receives the items listed on this booking in good working condition and agrees to return them on or before the agreed return time.',
    '2. The Renter is responsible for loss of or damage to the items while they are in the Renter’s care, normal wear excepted. The cost of repair or replacement may be taken from the security deposit.',
    '3. A late return is charged at the late fee that applies to the item. The Owner may charge for cleaning when an item is returned unreasonably dirty.',
    '4. Vehicles may be driven only by the Renter or a driver named on the booking, who must hold a valid licence. Vehicles are released and returned with a full tank.',
    '5. The security deposit is returned after the items have been inspected, less any charges under this agreement.',
    '6. The items remain the property of the Owner at all times and may not be sub-let, sold or pledged.',
    '',
    'By acknowledging this agreement the Renter confirms having read and accepted these terms.',
  ].join('\n'),
} as const;
