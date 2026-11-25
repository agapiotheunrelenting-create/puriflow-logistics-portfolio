import type { Area, Customer, Driver, HistoryEntry, Order, Vehicle, WaterType } from './types.js';

/** Depot / round origin (Backend Spec.md §14 open question — Dainfern assumed until Puriflow confirms). */
export const DEPOT: { lat: number; lng: number } = { lat: -25.995, lng: 27.99 };

export const SEED_AREAS: Area[] = [
  { name: 'Dainfern / Fourways', lat: -25.995, lng: 27.99, routeSeq: 1 },
  { name: 'Douglasdale', lat: -26.025, lng: 27.98, routeSeq: 2 },
  { name: 'Bryanston', lat: -26.05, lng: 28.02, routeSeq: 3 },
  { name: 'Ferndale / Randburg', lat: -26.094, lng: 28.0, routeSeq: 4 },
  { name: 'Sandton', lat: -26.107, lng: 28.057, routeSeq: 5 },
  { name: 'Rivonia', lat: -26.057, lng: 28.06, routeSeq: 6 }
];

/* The owner, 25 October: the plates are exact — the truck DEMO 02 GP and the bakkie DEMO 01 GP. The driver taps one at sign-in. */
export const SEED_VEHICLES: Vehicle[] = [
  { registration: 'DEMO-16 GP', description: 'Truck', active: true },
  { registration: 'DEMO-17 GP', description: 'Bakkie', active: true }
];

/**
 * Login codes replace SA ID numbers as the login credential (POPIA — an ID number is sensitive
 * personal information and shouldn't be collected just to authenticate a shift login; a login
 * code is not personal data and can be written down without creating a liability). Driver
 * passwords are still placeholders — replace via the management-only seed re-run once Puriflow
 * supplies real ones; nothing else in the system needs to change.
 */
/* The office's own codes (September 2026). Each person keeps their account — the employee
   number is what identifies it, so their history and assignments stay with them — and the code
   they had before is listed so a password already set in Render under it still applies. */
export const SEED_DRIVERS: (Driver & { loginCode: string; password: string; previousLoginCodes?: string[] })[] = [
  { id: 'd1', name: 'Thabo Demo', employeeNo: 'EMP-DEMO', active: true, loginCode: 'DEMODR3', previousLoginCodes: ['DR001'], password: 'change-me-locally' },
  { id: 'd2', name: 'Sipho Demo', employeeNo: 'EMP-DEMO', active: true, loginCode: 'DEMODR2', previousLoginCodes: ['DR002'], password: 'change-me-locally' }
];

export const SEED_MANAGEMENT = {
  id: 'm1',
  name: 'Manager Demo',
  loginCode: 'DEMOMG1',
  password: 'change-me-locally'
};

/** Technicians — scoped to Filter Service and Installation orders only. */
export const SEED_TECHNICIANS: (Driver & { loginCode: string; password: string; previousLoginCodes?: string[] })[] = [
  { id: 't1', name: 'Anele Demo', employeeNo: 'EMP-DEMO', active: true, loginCode: 'DEMOTC5', previousLoginCodes: ['TECH001'], password: 'change-me-locally' },
  { id: 't2', name: 'Bheki Demo', employeeNo: 'EMP-DEMO', active: true, loginCode: 'DEMOTC4', previousLoginCodes: ['TECH002'], password: 'change-me-locally' }
];

/**
 * The Render setting a login's password is read from: SEED_PW_ and the code, upper case, with
 * anything but letters and digits turned into _ — DEMODR3 reads SEED_PW_DEMODR3. Not every host
 * accepts other characters in a variable's name, and a name Render will not save is a password
 * that silently never arrives.
 */
export const seedPasswordKey = (loginCode: string) =>
  `SEED_PW_${loginCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '_')}`;

interface SeedCustomerRow {
  id: string;
  name: string;
  address: string;
  area: string;
  waterType: WaterType;
  balance: number;
}

const SEED_CUSTOMER_ROWS: SeedCustomerRow[] = [
  { id: 'c1', name: 'Demo Customer 1', address: '1 Example Street', area: 'Dainfern / Fourways', waterType: 'mineralised', balance: 0 },
  { id: 'c2', name: 'Demo Customer 2', address: '1 Example Street', area: 'Dainfern / Fourways', waterType: 'alkaline', balance: 0 },
  { id: 'c3', name: 'Demo Customer 3', address: '1 Example Street', area: 'Dainfern / Fourways', waterType: 'mineralised', balance: 0 },
  { id: 'c4', name: 'Demo Customer 4', address: '1 Example Street', area: 'Dainfern / Fourways', waterType: 'mineralised', balance: 2 },
  { id: 'c5', name: 'Demo Customer 5', address: '1 Example Street', area: 'Douglasdale', waterType: 'alkaline', balance: 0 },
  { id: 'c6', name: 'Demo Customer 6', address: '1 Example Street', area: 'Douglasdale', waterType: 'mineralised', balance: 0 },
  { id: 'c7', name: 'Demo Customer 7', address: '1 Example Street', area: 'Douglasdale', waterType: 'mineralised', balance: 2 },
  { id: 'c8', name: 'Demo Customer 8', address: '1 Example Street', area: 'Bryanston', waterType: 'alkaline', balance: 0 },
  { id: 'c9', name: 'Demo Customer 9', address: '1 Example Street', area: 'Sandton', waterType: 'mineralised', balance: 0 },
  { id: 'c10', name: 'Demo Customer 10', address: '1 Example Street', area: 'Rivonia', waterType: 'alkaline', balance: 4 },
  { id: 'c11', name: 'Demo Customer 11', address: '1 Example Street', area: 'Ferndale / Randburg', waterType: 'mineralised', balance: 2 },
  { id: 'c12', name: 'Demo Customer 12', address: '1 Example Street', area: 'Ferndale / Randburg', waterType: 'mineralised', balance: -2 },
  { id: 'c13', name: 'Demo Customer 13', address: '1 Example Street', area: 'Ferndale / Randburg', waterType: 'alkaline', balance: 0 },
  { id: 'c14', name: 'Demo Customer 14', address: '1 Example Street', area: 'Ferndale / Randburg', waterType: 'mineralised', balance: 0 },
  { id: 'c15', name: 'Demo Customer 15', address: '1 Example Street', area: 'Ferndale / Randburg', waterType: 'mineralised', balance: 0 }
];

export const SEED_CUSTOMERS: Customer[] = SEED_CUSTOMER_ROWS.map((r) => ({
  id: r.id,
  name: r.name,
  address: r.address,
  area: r.area,
  waterType: r.waterType,
  monthlyQuota: 4,
  phone: null,
  email: null,
  deliveryNotes: '',
  bottleBalance: r.balance,
  active: true
}));

function waterLabel(w: WaterType) {
  return w === 'mineralised' ? 'Mineralised Water' : 'Alkaline Water';
}

export const SEED_ORDERS: Order[] = [
  ...SEED_CUSTOMER_ROWS.map((r, i) => ({
    id: `o${i + 1}`,
    reference: `RD-2609${String(i + 1).padStart(2, '0')}`,
    customerId: r.id,
    kind: 'rental' as const,
    category: null,
    serviceType: null,
    typeLabel: 'Rental Delivery',
    source: 'September monthly round',
    status: 'pending' as const,
    hasBottles: true, fulfilment: 'deliver' as const,
    notes: '',
    scheduledMonth: '2026-09-01',
    items: [{ id: `o${i + 1}-i1`, productName: `18.9L ${waterLabel(r.waterType)}`, qtyOrdered: 4, qtyDelivered: null }]
  })),
  {
    id: 'o101',
    reference: 'RX-260914',
    customerId: 'c10',
    kind: 'refill',
    category: null,
    serviceType: null,
    typeLabel: 'Refill & Exchange',
    source: 'WhatsApp order · received 07:42',
    status: 'pending',
    hasBottles: true, fulfilment: 'deliver' as const,
    notes: 'Reception on 3rd floor, ask for Naledi.',
    scheduledMonth: null,
    items: [{ id: 'o101-i1', productName: '18.9L Alkaline Water', qtyOrdered: 2, qtyDelivered: null }]
  },
  {
    id: 'o102',
    reference: 'RX-260915',
    customerId: 'c14',
    kind: 'refill',
    category: null,
    serviceType: null,
    typeLabel: 'Refill & Exchange',
    source: 'WhatsApp order · received 08:05',
    status: 'pending',
    hasBottles: true, fulfilment: 'deliver' as const,
    notes: '',
    scheduledMonth: null,
    items: [{ id: 'o102-i1', productName: '18.9L Mineralised Water', qtyOrdered: 1, qtyDelivered: null }]
  },
  {
    id: 'o201',
    reference: 'EQ-260903',
    customerId: 'c8',
    kind: 'other',
    category: 'filter_service',
    serviceType: 'Reverse Osmosis (Under-Sink RO)',
    typeLabel: 'RO System / Equipment',
    source: 'Office instruction',
    status: 'pending',
    hasBottles: false, fulfilment: 'deliver' as const,
    notes: 'Install after the rental drop.',
    scheduledMonth: null,
    items: [{ id: 'o201-i1', productName: 'RO system — under-counter', qtyOrdered: 1, qtyDelivered: null }]
  },
  {
    id: 'o202',
    reference: 'IN-260910',
    customerId: 'c9',
    kind: 'other',
    category: 'installation',
    serviceType: 'Filter Replacement - Undersink RO',
    typeLabel: 'Scheduled Installation',
    source: 'Puriflow ops — scheduled installation',
    status: 'pending',
    hasBottles: false, fulfilment: 'deliver' as const,
    notes: 'New site — access via reception, ask for facilities.',
    scheduledMonth: null,
    items: [{ id: 'o202-i1', productName: 'Under-sink filtration unit', qtyOrdered: 1, qtyDelivered: null }]
  }
];

/**
 * Demo jobs for the technician's two sections, so Filter Service and Installations can both be
 * exercised end to end with realistic service types. Kept separate from SEED_CUSTOMERS/SEED_ORDERS
 * above because those only ever run against an empty database, while these are inserted
 * if-absent on every seed run (keyed on external_id / reference) so they also reach a database
 * that already has live data in it. Nothing here overwrites an existing row.
 */
export interface DemoJob {
  customer: { externalId: string; name: string; address: string; area: string; waterType: WaterType };
  order: {
    reference: string;
    category: 'filter_service' | 'installation';
    serviceType: string;
    typeLabel: string;
    source: string;
    notes: string;
    items: { productName: string; qtyOrdered: number }[];
  };
}

export const SEED_DEMO_JOBS: DemoJob[] = [
  {
    customer: {
      externalId: 'DEMO-C1',
      name: 'Riverside Dental Practice',
      address: '1 Example Street',
      area: 'Douglasdale',
      waterType: 'mineralised'
    },
    order: {
      reference: 'FS-260921',
      category: 'filter_service',
      serviceType: 'Filter Replacement - Undersink RO',
      typeLabel: 'Scheduled filter service',
      source: 'Puriflow ops — 6-month service cycle',
      notes: 'Reception will show you to the back kitchen. Service both under-sink units.',
      items: [
        { productName: 'Sediment pre-filter 5 micron', qtyOrdered: 2 },
        { productName: 'Carbon block filter', qtyOrdered: 2 }
      ]
    }
  },
  {
    customer: {
      externalId: 'DEMO-C2',
      name: 'Kloofview Guest Lodge',
      address: '1 Example Street',
      area: 'Bryanston',
      waterType: 'alkaline'
    },
    order: {
      reference: 'FS-260922',
      category: 'filter_service',
      serviceType: 'Filter Replacement - Whole House',
      typeLabel: 'Whole house filter service',
      source: 'Puriflow ops — customer call-out',
      notes: 'Guests report reduced pressure on the second floor. Check housing seals.',
      items: [
        { productName: 'Whole house filter cartridge', qtyOrdered: 3 },
        { productName: 'Housing O-ring set', qtyOrdered: 1 }
      ]
    }
  },
  {
    customer: {
      externalId: 'DEMO-C3',
      name: 'Marais Smallholding',
      address: '1 Example Street',
      area: 'Ferndale / Randburg',
      waterType: 'mineralised'
    },
    order: {
      reference: 'FS-260923',
      category: 'filter_service',
      serviceType: 'Filter Replacement - Borehole',
      typeLabel: 'Borehole filtration service',
      source: 'Puriflow ops — quarterly borehole service',
      notes: 'Borehole pump house is behind the garage. Gate code at the office.',
      items: [
        { productName: 'Borehole sediment cartridge', qtyOrdered: 2 },
        { productName: 'UV lamp replacement', qtyOrdered: 1 }
      ]
    }
  },
  {
    customer: {
      externalId: 'DEMO-C4',
      name: 'Westfield Corporate Park',
      address: '1 Example Street',
      area: 'Sandton',
      waterType: 'alkaline'
    },
    order: {
      reference: 'IN-260931',
      category: 'installation',
      serviceType: 'Reverse Osmosis (Under-Sink RO)',
      typeLabel: 'New RO installation',
      source: 'Puriflow ops — new contract',
      notes: 'Install in the 4th floor staff kitchen. Building access via security desk.',
      items: [
        { productName: 'Under-sink RO system', qtyOrdered: 1 },
        { productName: 'Chrome faucet kit', qtyOrdered: 1 }
      ]
    }
  },
  {
    customer: {
      externalId: 'DEMO-C5',
      name: 'Aloe Ridge Estate — Clubhouse',
      address: '1 Example Street',
      area: 'Dainfern / Fourways',
      waterType: 'mineralised'
    },
    order: {
      reference: 'IN-260932',
      category: 'installation',
      serviceType: '5-Stage S.M.A.R.T System',
      typeLabel: 'New system installation',
      source: 'Puriflow ops — estate upgrade',
      notes: 'Clubhouse kitchen. Estate requires sign-in at the main gate.',
      items: [
        { productName: '5-stage S.M.A.R.T filtration system', qtyOrdered: 1 },
        { productName: 'Mounting bracket set', qtyOrdered: 1 }
      ]
    }
  },
  {
    customer: {
      externalId: 'DEMO-C6',
      name: 'Hilltop Primary School',
      address: '1 Example Street',
      area: 'Douglasdale',
      waterType: 'mineralised'
    },
    order: {
      reference: 'IN-260933',
      category: 'installation',
      serviceType: 'House Filtration',
      typeLabel: 'Bulk filtration installation',
      source: 'Puriflow ops — school supply contract',
      notes: 'Install at the tuck shop and staff room. Work outside school hours if possible.',
      items: [
        { productName: 'House filtration unit', qtyOrdered: 2 },
        { productName: 'Inline connector kit', qtyOrdered: 2 }
      ]
    }
  }
];

export const SEED_HISTORY: HistoryEntry[] = [
  { id: 'h1', customerId: 'c10', date: '2026-08-28', title: 'August monthly round', detail: '4 × 18.9L Alkaline delivered · 0 collected', balance: 4 },
  { id: 'h2', customerId: 'c10', date: '2026-08-12', title: 'Refill & exchange', detail: '2 × 18.9L Alkaline', balance: null },
  { id: 'h3', customerId: 'c10', date: '2026-07-31', title: 'July monthly round', detail: '4 × 18.9L Alkaline delivered · 4 collected', balance: 0 },
  { id: 'h4', customerId: 'c11', date: '2026-08-27', title: 'August monthly round', detail: '4 × 18.9L Mineralised delivered · 2 collected', balance: 2 },
  { id: 'h5', customerId: 'c11', date: '2026-07-30', title: 'July monthly round', detail: '4 × 18.9L Mineralised delivered · 4 collected', balance: 0 },
  { id: 'h6', customerId: 'c12', date: '2026-08-27', title: 'August monthly round', detail: '2 × 18.9L Mineralised delivered · 4 collected', balance: -2 },
  { id: 'h7', customerId: 'c8', date: '2026-08-26', title: 'August monthly round', detail: '4 × 18.9L Alkaline delivered · 4 collected', balance: 0 },
  { id: 'h8', customerId: 'c1', date: '2026-08-26', title: 'August monthly round', detail: '4 × 18.9L Mineralised delivered · 4 collected', balance: 0 }
];
