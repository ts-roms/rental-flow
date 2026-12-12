import type { AttributeDataType, AttributeScope, InventoryModel } from '@rentflow/types';

export interface TemplateAttribute {
  label: string;
  dataType: AttributeDataType;
  scope: AttributeScope;
  isRequired?: boolean;
  options?: string[];
  unit?: string;
  min?: number;
  max?: number;
}

export interface CategoryTemplate {
  key: string;
  name: string;
  description: string;
  inventoryModel: InventoryModel;
  inspectionRequired: boolean;
  requiredDocuments: string[];
  attributes: TemplateAttribute[];
}

const text = (label: string, scope: AttributeScope, isRequired = false): TemplateAttribute => ({
  label,
  dataType: 'TEXT',
  scope,
  isRequired,
});
const number = (
  label: string,
  scope: AttributeScope,
  extra: Partial<TemplateAttribute> = {},
): TemplateAttribute => ({ label, dataType: 'NUMBER', scope, min: 0, ...extra });
const select = (
  label: string,
  scope: AttributeScope,
  options: string[],
  isRequired = false,
): TemplateAttribute => ({ label, dataType: 'SELECT', scope, options, isRequired });
const multi = (label: string, scope: AttributeScope, options: string[]): TemplateAttribute => ({
  label,
  dataType: 'MULTI_SELECT',
  scope,
  options,
});
const flag = (label: string, scope: AttributeScope): TemplateAttribute => ({
  label,
  dataType: 'BOOLEAN',
  scope,
});
const date = (label: string, scope: AttributeScope): TemplateAttribute => ({
  label,
  dataType: 'DATE',
  scope,
});

const VEHICLE_ATTRIBUTES: TemplateAttribute[] = [
  text('Make', 'PRODUCT', true),
  text('Model', 'PRODUCT', true),
  number('Year', 'PRODUCT', { min: 1950, max: 2100 }),
  select('Transmission', 'PRODUCT', ['Automatic', 'Manual']),
  select('Fuel type', 'PRODUCT', ['Gasoline', 'Diesel', 'Hybrid', 'Electric']),
  text('Plate number', 'ASSET', true),
  number('Mileage', 'ASSET', { unit: 'km' }),
  text('Insurance policy number', 'ASSET'),
  date('Insurance expiry', 'ASSET'),
  date('Registration expiry', 'ASSET'),
  text('Driver name', 'BOOKING'),
  text("Driver's licence number", 'BOOKING'),
];

/**
 * Starting points a business can add in one step and then change freely.
 * These are suggestions only: nothing in the engine depends on them, and a
 * category created from one is an ordinary category.
 */
export const CATEGORY_TEMPLATES: readonly CategoryTemplate[] = [
  {
    key: 'dress',
    name: 'Dress and fashion',
    description: 'Gowns, suits, costumes, and accessories.',
    inventoryModel: 'SERIALIZED',
    inspectionRequired: true,
    requiredDocuments: ['Valid ID'],
    attributes: [
      text('Designer', 'PRODUCT'),
      select('Garment type', 'PRODUCT', [
        'Gown',
        'Dress',
        'Suit',
        'Barong',
        'Costume',
        'Accessory',
      ]),
      text('Color', 'PRODUCT'),
      text('Cleaning requirements', 'PRODUCT'),
      flag('Fitting appointment needed', 'PRODUCT'),
      select('Size', 'ASSET', ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'Custom']),
      number('Bust', 'ASSET', { unit: 'cm' }),
      number('Waist', 'ASSET', { unit: 'cm' }),
      number('Hips', 'ASSET', { unit: 'cm' }),
      number('Length', 'ASSET', { unit: 'cm' }),
    ],
  },
  {
    key: 'car',
    name: 'Cars and vehicles',
    description: 'Cars, vans, pickups, and other four-wheeled vehicles.',
    inventoryModel: 'SERIALIZED',
    inspectionRequired: true,
    requiredDocuments: ["Driver's licence", 'Valid ID'],
    attributes: [...VEHICLE_ATTRIBUTES, number('Seats', 'PRODUCT', { min: 1, max: 100 })],
  },
  {
    key: 'motorcycle',
    name: 'Motorcycles',
    description: 'Motorcycles and scooters.',
    inventoryModel: 'SERIALIZED',
    inspectionRequired: true,
    requiredDocuments: ["Driver's licence", 'Valid ID'],
    attributes: [
      ...VEHICLE_ATTRIBUTES,
      number('Engine displacement', 'PRODUCT', { unit: 'cc' }),
      flag('Helmet included', 'PRODUCT'),
    ],
  },
  {
    key: 'sports-court',
    name: 'Sports courts',
    description: 'Basketball, badminton, tennis, and other courts booked by the hour.',
    inventoryModel: 'RESOURCE',
    inspectionRequired: false,
    requiredDocuments: [],
    attributes: [
      select(
        'Sport',
        'PRODUCT',
        ['Basketball', 'Badminton', 'Tennis', 'Pickleball', 'Volleyball', 'Futsal'],
        true,
      ),
      flag('Indoor', 'PRODUCT'),
      select('Surface', 'ASSET', ['Hardwood', 'Synthetic', 'Concrete', 'Clay', 'Grass', 'Rubber']),
      flag('Lighting', 'ASSET'),
      number('Number of players', 'BOOKING', { min: 1 }),
    ],
  },
  {
    key: 'sports-facility',
    name: 'Sports facilities',
    description: 'Gyms, pools, fields, and studios.',
    inventoryModel: 'RESOURCE',
    inspectionRequired: false,
    requiredDocuments: [],
    attributes: [
      text('Facility type', 'PRODUCT', true),
      multi('Amenities', 'PRODUCT', ['Showers', 'Lockers', 'Parking', 'Wi-Fi', 'Air conditioning']),
      number('Floor area', 'ASSET', { unit: 'sqm' }),
    ],
  },
  {
    key: 'equipment',
    name: 'Equipment',
    description: 'General equipment rented by the piece.',
    inventoryModel: 'SERIALIZED',
    inspectionRequired: true,
    requiredDocuments: ['Valid ID'],
    attributes: [
      text('Manufacturer', 'PRODUCT'),
      text('Model', 'PRODUCT'),
      text('Technical specifications', 'PRODUCT'),
      text('Included accessories', 'PRODUCT'),
      date('Last serviced', 'ASSET'),
      date('Next service due', 'ASSET'),
    ],
  },
  {
    key: 'machinery',
    name: 'Machinery',
    description: 'Heavy and powered machinery.',
    inventoryModel: 'SERIALIZED',
    inspectionRequired: true,
    requiredDocuments: ['Valid ID', 'Operator certificate'],
    attributes: [
      text('Manufacturer', 'PRODUCT'),
      text('Model', 'PRODUCT'),
      select('Power source', 'PRODUCT', ['Diesel', 'Gasoline', 'Electric', 'Manual']),
      number('Rated capacity', 'PRODUCT'),
      flag('Operator required', 'PRODUCT'),
      number('Operating hours', 'ASSET', { unit: 'h' }),
      date('Next service due', 'ASSET'),
    ],
  },
  {
    key: 'camera',
    name: 'Camera equipment',
    description: 'Cameras, lenses, lighting, and audio gear.',
    inventoryModel: 'SERIALIZED',
    inspectionRequired: true,
    requiredDocuments: ['Valid ID'],
    attributes: [
      text('Brand', 'PRODUCT'),
      select('Type', 'PRODUCT', ['Camera body', 'Lens', 'Lighting', 'Audio', 'Support', 'Drone']),
      text('Mount', 'PRODUCT'),
      text('Included accessories', 'PRODUCT'),
      number('Shutter count', 'ASSET'),
    ],
  },
  {
    key: 'venue',
    name: 'Venues',
    description: 'Function halls, event spaces, and meeting rooms.',
    inventoryModel: 'RESOURCE',
    inspectionRequired: false,
    requiredDocuments: ['Valid ID'],
    attributes: [
      multi('Amenities', 'PRODUCT', [
        'Air conditioning',
        'Sound system',
        'Projector',
        'Stage',
        'Kitchen',
        'Parking',
        'Wi-Fi',
      ]),
      multi('Suitable for', 'PRODUCT', ['Wedding', 'Birthday', 'Corporate', 'Seminar', 'Reunion']),
      number('Setup time', 'PRODUCT', { unit: 'min' }),
      number('Teardown time', 'PRODUCT', { unit: 'min' }),
      number('Floor area', 'ASSET', { unit: 'sqm' }),
      text('Event type', 'BOOKING'),
      number('Expected guests', 'BOOKING', { min: 1 }),
    ],
  },
  {
    key: 'property',
    name: 'Houses and rooms',
    description: 'Houses, apartments, rooms, and bed spaces rented by the night or month.',
    // Each house or room is one unit with its own calendar, rented by the day, week or month.
    inventoryModel: 'SERIALIZED',
    inspectionRequired: true,
    requiredDocuments: ['Valid ID'],
    attributes: [
      select(
        'Property type',
        'PRODUCT',
        ['House', 'Apartment', 'Condominium unit', 'Studio', 'Room', 'Bed space'],
        true,
      ),
      number('Bedrooms', 'PRODUCT'),
      number('Bathrooms', 'PRODUCT'),
      number('Sleeps', 'PRODUCT', { min: 1, unit: 'people' }),
      select('Furnishing', 'PRODUCT', ['Unfurnished', 'Semi-furnished', 'Fully furnished']),
      multi('Amenities', 'PRODUCT', [
        'Air conditioning',
        'Wi-Fi',
        'Kitchen',
        'Own bathroom',
        'Parking',
        'Laundry',
        'Water included',
        'Electricity included',
        'Pets allowed',
      ]),
      text('Unit or room number', 'ASSET'),
      text('Address', 'ASSET'),
      number('Floor area', 'ASSET', { unit: 'sqm' }),
      number('Occupants', 'BOOKING', { min: 1 }),
    ],
  },
  {
    key: 'furniture',
    name: 'Furniture',
    description: 'Tables, chairs, and furnishings, counted rather than tracked one by one.',
    inventoryModel: 'QUANTITY',
    inspectionRequired: false,
    requiredDocuments: [],
    attributes: [
      text('Material', 'PRODUCT'),
      text('Color', 'PRODUCT'),
      text('Dimensions', 'PRODUCT'),
    ],
  },
  {
    key: 'appliances',
    name: 'Appliances',
    description: 'Household and commercial appliances.',
    inventoryModel: 'SERIALIZED',
    inspectionRequired: true,
    requiredDocuments: ['Valid ID'],
    attributes: [
      text('Brand', 'PRODUCT'),
      text('Model', 'PRODUCT'),
      number('Power rating', 'PRODUCT', { unit: 'W' }),
      date('Warranty expiry', 'ASSET'),
    ],
  },
  {
    key: 'event-equipment',
    name: 'Party and event equipment',
    description: 'Tents, sound systems, lights, tableware, and décor.',
    inventoryModel: 'QUANTITY',
    inspectionRequired: false,
    requiredDocuments: [],
    attributes: [
      select('Type', 'PRODUCT', [
        'Tent',
        'Sound',
        'Lighting',
        'Tableware',
        'Linen',
        'Décor',
        'Games',
      ]),
      text('Dimensions', 'PRODUCT'),
      flag('Setup service available', 'PRODUCT'),
    ],
  },
  {
    key: 'construction-tools',
    name: 'Tools and construction equipment',
    description: 'Power tools, scaffolding, and site equipment.',
    inventoryModel: 'SERIALIZED',
    inspectionRequired: true,
    requiredDocuments: ['Valid ID'],
    attributes: [
      text('Brand', 'PRODUCT'),
      text('Model', 'PRODUCT'),
      select('Power source', 'PRODUCT', ['Corded', 'Battery', 'Gasoline', 'Pneumatic', 'Manual']),
      text('Safety notes', 'PRODUCT'),
      date('Last safety check', 'ASSET'),
    ],
  },
];
