import type { Fulfilment } from './integration.js';

/** v105: 'coordinator' is the Warehouse Coordinator, who counts the Warehouse (Ops' Puriflow Inventory). */
/** Ops v148: 'workshop' repairs dispensers — its repairs list (kept in Puriflow Ops) and the team chat. */
export type Role = 'driver' | 'management' | 'technician' | 'coordinator' | 'workshop';

export type WaterType = 'mineralised' | 'alkaline';

export function waterTypeLabel(w: WaterType): string {
  return w === 'mineralised' ? 'Mineralised Water' : 'Alkaline Water';
}

export interface Area {
  name: string;
  lat: number;
  lng: number;
  routeSeq: number;
}

export interface Customer {
  id: string;
  name: string;
  address: string;
  area: string;
  /** v132: Region / Suburb as the office reads it ("Randburg / North Riding"); null until Ops sends it. */
  place?: string | null;
  waterType: WaterType;
  monthlyQuota: number;
  /** Never sent to a driver session. */
  phone: string | null;
  /** Never sent to a driver session. */
  email: string | null;
  deliveryNotes: string;
  bottleBalance: number;
  active: boolean;
}

/** Customer projection safe to send to a driver device — no contact details. */
export type DriverCustomer = Omit<Customer, 'phone' | 'email'>;

export function toDriverCustomer(c: Customer): DriverCustomer {
  const { phone, email, ...rest } = c;
  void phone;
  void email;
  return rest;
}

export interface Driver {
  id: string;
  name: string;
  employeeNo: string;
  active: boolean;
}

export interface Vehicle {
  registration: string;
  description: string;
  active: boolean;
}

export type OrderKind = 'rental' | 'refill' | 'other';
export type OrderStatus = 'pending' | 'in_progress' | 'completed' | 'cancelled' | 'not_delivered';

/**
 * Why a delivery did not happen (Puriflow Ops v96). The office, 1 October:
 * "the customer was not at the residence, did not let us in, did not pick
 * up the phone … the customer did not answer the phone to open the gate for
 * us via the security gate, so we left." The driver picks one; the office
 * reads it and sets a new date. 'other' needs the driver's own words.
 */
export const NOT_DELIVERED_REASONS = [
  { id: 'no_answer_gate', label: 'No answer at the gate or on the phone', hint: 'Security gate or intercom — nobody opened, the phone rang out' },
  { id: 'nobody_home', label: 'Nobody home', hint: 'The customer was not at the address' },
  { id: 'not_let_in', label: 'Not let in', hint: 'Security or the customer would not let us in' },
  { id: 'asked_another_day', label: 'Customer asked for another day', hint: 'They want the delivery rescheduled' },
  { id: 'cannot_reach', label: 'Could not get to the address', hint: 'Wrong address, road closed, unsafe to stop' },
  /* Ops v217.7 (W69, the owner, 8 November): a rental's month refilled with another company counts as taken; the office
     closes the order and the next delivery exchanges their bottles for ours. Only on a rental's order. */
  { id: 'refilled_elsewhere', label: 'Refilled with another company', hint: 'They had this month\'s water from someone else', only: 'rental' },
  { id: 'other', label: 'Other', hint: 'Say what happened' }
] as const;
/** The reasons a driver may give on an order of this kind ('refilled_elsewhere' on a rental's only). */
export function notDeliveredReasonsFor(kind: string | null | undefined) {
  return NOT_DELIVERED_REASONS.filter((r) => !('only' in r) || r.only === kind);
}
export type NotDeliveredReason = (typeof NOT_DELIVERED_REASONS)[number]['id'];
export const NOT_DELIVERED_REASON_IDS = NOT_DELIVERED_REASONS.map((r) => r.id) as [NotDeliveredReason, ...NotDeliveredReason[]];
export function notDeliveredLabel(id: string | null | undefined): string {
  return NOT_DELIVERED_REASONS.find((r) => r.id === id)?.label ?? 'Not delivered';
}

/** The driver's word that a delivery did not happen, and why. */
export interface NotDelivered {
  reason: NotDeliveredReason;
  label: string;
  note: string | null;
  at: string;
  /** How many times this order has come back undelivered, this one included. */
  count: number;
}

/**
 * Sub-groups within kind = 'other' for display in the driver app's Other-orders section.
 * Not a closed set at the type level — ops can send any string as `category` on the intake
 * webhook and it displays as-is (see ORDER_CATEGORY_LABELS for the ones with a known label).
 */
export type KnownOrderCategory = 'filter_service' | 'installation' | 'callout' | 'dispenser' | 'product' | 'branded_water';

export const ORDER_CATEGORY_LABELS: Record<KnownOrderCategory, string> = {
  filter_service: 'Filter service',
  installation: 'Installations',
  callout: 'Call-outs',
  dispenser: 'Dispensers',
  product: 'Product orders',
  branded_water: 'Branded water supply'
};

/**
 * Categories the technician role owns exclusively — kept in their own separate menu
 * sections on the technician's device, and excluded from the driver's Other-orders list so
 * the same order is never handled by two different roles.
 */
/* PH-MENUS (the owner, 15 November): the technician's five menus — Home, Installations, Filter service, Call-outs and
   Dispensers — each job in exactly one. A call-out (and a site visit or repair) is Ops' callout; a dispenser service at the
   customer (or a cleaning) is Ops' dispenser. */
export const TECHNICIAN_CATEGORIES = ['filter_service', 'installation', 'callout', 'dispenser'] as const;
export type TechnicianCategory = (typeof TECHNICIAN_CATEGORIES)[number];
/** Where each of the technician's lists is on the phone. */
export const TECHNICIAN_PATH: Record<TechnicianCategory, string> = {
  filter_service: '/technician/filter-service',
  installation: '/technician/installations',
  callout: '/technician/callouts',
  dispenser: '/technician/dispensers'
};
/** The list a job belongs to, by its category; a driver's job goes back to the run sheet. */
export function technicianPath(category: string | null | undefined): string {
  return TECHNICIAN_PATH[category as TechnicianCategory] ?? '/run-sheet';
}

export function orderCategoryLabel(category: string | null): string {
  if (!category) return 'Other';
  return ORDER_CATEGORY_LABELS[category as KnownOrderCategory] ?? category;
}

export interface OrderItem {
  id: string;
  productName: string;
  qtyOrdered: number;
  qtyDelivered: number | null;
  /** Puriflow Ops' own key for a part on a job card ("pre0", "membrane").
   * Present only on the parts of a filter service or installation raised
   * in Ops; it is what the technician's tick is matched back by. */
  ref?: string | null;
  /** v111: 'bottles' on a bottle order's own line — the count asked for under Bottles. */
  role?: 'bottles' | null;
}

/** v101: why an order opens on a later day — the office moved it there, or dated it for it. */
export type OpensWhy = 'rescheduled' | 'planned';

export interface Order {
  id: string;
  reference: string;
  customerId: string;
  kind: OrderKind;
  category: string | null;
  /** Granular installation/service type set by Puriflow ops on intake — e.g. "Reverse Osmosis
   * (Under-Sink RO)", "Filter Replacement - Whole House". Shown read-only on the job card;
   * never picked by the technician, since ops already knows the nature of the job. */
  serviceType: string | null;
  typeLabel: string;
  source: string;
  status: OrderStatus;
  hasBottles: boolean;
  /** Delivered to the customer, or collected by them from the plant.
   *  Puriflow ops owns this and can change it between orders, so it
   *  travels on the order rather than on the customer record. */
  fulfilment: Fulfilment;
  notes: string;
  scheduledMonth: string | null;
  items: OrderItem[];
  /** What the office asked for: bottles to deliver and empties to collect. Absent on orders
   *  raised here and on orders from before the office sent it. */
  bottlesExpected?: { deliver: number; collect: number; place?: number; placeOnSwap?: number } | null;
  /** v107 (DRV-09/10): the office recorded this visit itself (Bulk Log, Record it from the office);
   *  with status cancelled, it reads "recorded by the office" rather than "removed". */
  closedByOffice?: boolean;
  /** v113 (DRV-07): when a completed order was done (ISO), for the Done filters. */
  completedAt?: string | null;
  /** v99: the office rescheduled it to this day (YYYY-MM-DD); v101: or dated it for this day.
   *  Until then it is greyed and cannot be fulfilled. Absent or null: open. */
  opensOn?: string | null;
  /** v101: why it opens on that day — moved to it ('rescheduled') or planned for it
   *  ('planned'). Absent or null reads as rescheduled, as every order before v101 was. */
  opensWhy?: OpensWhy | null;
  /** v135: a water treatment service with the customer's own filters — labour only; nothing
   *  is taken from stock. Absent: Puriflow's parts, as before. */
  labourOnly?: boolean;
  /** Release 13: what the office says is left to pay on the order's invoice, when it sent the order. Null: the office
   *  says there is none (no invoice linked, or it was voided). Absent: the office has not sent the order since this
   *  release (toPayOf then reads the office's own words in the notes). */
  payment?: OrderPayment | null;
  /** v219.8 (SB218-O5): a dispenser service at the customer — the checklist the office sent with it. Absent otherwise. */
  dispenserCheck?: DispenserCheckDef | null;
  /** V10.1 CO-1: a call-out — what the office booked (purpose, systems, water source, symptoms, its words). Absent otherwise. */
  callout?: import('./callout.js').CalloutBrief | null;
  /** V10.1 CO-1: the customer's history as the office has it, sent with a technician's job (kept on the phone). */
  techHistory?: import('./callout.js').TechHistory | null;
  /** Who the office chose for this job, and the login it matched (null when the name matched
   *  none). A technician's lists show their own jobs and jobs for nobody. Absent or null on
   *  orders from before the office sent it. */
  assignedTo?: { name: string; driverId: string | null } | null;
  /** The office marked this month's exchange for the free dispenser service: the driver
   *  services the dispenser and ticks it. Absent or false on every other order. */
  dispenserServiceDue?: boolean;
  /** Set while the order is 'not_delivered': the driver's reason (v96). */
  notDelivered?: NotDelivered | null;
  /** Tried before and not delivered, then sent again: how many times. 0 or absent otherwise. */
  attempts?: number;
  /** v132: who signed for it, once completed. Another driver's name reads "Handled by …" on this phone. */
  doneBy?: { driverId: string; name: string } | null;
}

/** Per-category wording so a technician's completed record reads as a "service summary" or
 * "installation summary" — these are never delivered, so "delivery summary" doesn't apply. */
export const TECHNICIAN_SUMMARY_LABEL: Record<TechnicianCategory, string> = {
  filter_service: 'Service summary',
  installation: 'Installation summary',
  callout: 'Call-out summary',
  dispenser: 'Dispenser service summary'
};

export const TECHNICIAN_SUMMARY_LIST_LABEL: Record<TechnicianCategory, string> = {
  filter_service: 'Back to filter service list',
  installation: 'Back to installations',
  callout: 'Back to call-outs',
  dispenser: 'Back to dispensers'
};

export interface Delivery {
  id: string;
  orderId: string;
  driverId: string;
  driverIdNumber: string;
  vehicleRegistration: string | null;
  completedAt: string;
  bottlesOpening: number;
  bottlesDelivered: number;
  bottlesCollected: number;
  bottlesClosing: number;
  signeeName: string;
  customerSignature: string;
  driverSignature: string;
  photo: string | null;
  notes: string;
  lat: number | null;
  lng: number | null;
  accuracyM: number | null;
  emailSentTo: string | null;
  emailSentAt: string | null;
  /** On an order marked for the dispenser service: whether the driver did it. Null when the
   *  order was not marked. */
  dispenserServiced?: boolean | null;
  /** Ops v148: on a rental stop, a faulty dispenser the driver collected for the workshop, and whether a working one
   *  was left. Null or absent when none was. */
  faultyDispenser?: { fault: string; swapped: boolean } | null;
  /** Money the driver took at the door, if any. */
  /** v136: with the receipt (a data URL) for card or cash, or word that the card machine emailed it to the office. */
  payment?: { amount: number; method: string; reference: string | null; receipt?: string | null; receiptEmailed?: boolean } | null;
}

export interface HistoryEntry {
  id: string;
  customerId: string;
  date: string;
  title: string;
  detail: string;
  balance: number | null;
}

export const CONTENT_LABEL_KEYS = [
  'app',
  'run',
  'refill',
  'branded',
  'product',
  'quota',
  'bottles',
  'delivered',
  'collected',
  'balance',
  'notes',
  'runTab',
  'refillTab',
  'brandedTab',
  'productTab'
] as const;

export type ContentLabelKey = (typeof CONTENT_LABEL_KEYS)[number];

export const CONTENT_LABEL_DEFAULTS: Record<ContentLabelKey, string> = {
  app: 'Puriflow driver',
  run: 'Rentals run sheet',
  refill: 'Refill & exchange',
  branded: 'Branded water supply',
  product: 'Product orders',
  quota: 'Monthly bottle quota',
  bottles: 'Bottle movement',
  delivered: 'Bottles delivered',
  collected: 'Empties collected',
  balance: 'Closing balance',
  notes: 'Delivery notes',
  runTab: 'Rentals',
  refillTab: 'Refills',
  brandedTab: 'Branded',
  productTab: 'Products'
};

export const CONTENT_LABEL_TITLES: Record<ContentLabelKey, string> = {
  app: 'Application name',
  run: 'Rentals section name',
  refill: 'Refill section name',
  branded: 'Branded water section name',
  product: 'Product orders section name',
  quota: 'Quota section label',
  bottles: 'Bottle section label',
  delivered: 'Delivered field label',
  collected: 'Collected field label',
  balance: 'Balance field label',
  notes: 'Notes field label',
  runTab: 'Rentals tab name — keep it short, it sits in the bottom bar',
  refillTab: 'Refills tab name — keep it short',
  brandedTab: 'Branded water tab name — keep it short',
  productTab: 'Product orders tab name — keep it short'
};

export type ContentLabels = Partial<Record<ContentLabelKey, string>>;

export interface DriverPosition {
  driverId: string;
  vehicleRegistration: string;
  lat: number;
  lng: number;
  accuracyM: number | null;
  recordedAt: string;
  onDuty: boolean;
}

export type JobCardStatus = 'open' | 'in_progress' | 'closed';

export interface JobCardMaterial {
  description: string;
  partModel: string;
  qty: number;
  unit: string;
  /** SiteVision Phase 4: an extra part picked from the office's price book (so the office can take it off stock). */
  productId?: string;
  /** V10.1 CO-8 (§I): what the line is. Absent on a card from before CO-8: the line was used, as it always read. */
  group?: JobCardMaterialGroup;
  /** V10.1 CO-8: why a part was not fitted (only on a "not-fitted" line). */
  reason?: NotFittedReason;
}

/** V10.1 CO-8 (spec §I): the groups a job card's lines are in, in the order the card shows them. */
export const JOB_CARD_MATERIAL_GROUPS = ['inspected', 'installed', 'replaced', 'fittings', 'consumables', 'not-fitted'] as const;
export type JobCardMaterialGroup = (typeof JOB_CARD_MATERIAL_GROUPS)[number];
export const JOB_CARD_MATERIAL_GROUP_LABEL: Record<JobCardMaterialGroup, string> = {
  inspected: 'Existing equipment inspected',
  installed: 'New equipment installed',
  replaced: 'Cartridges, membranes and media replaced',
  fittings: 'Fittings and plumbing accessories used',
  consumables: 'Service consumables used',
  'not-fitted': 'Not fitted, returned or proposed for quote'
};
/** The short word for the choice on a line (the phone at 390 px). */
export const JOB_CARD_MATERIAL_GROUP_SHORT: Record<JobCardMaterialGroup, string> = {
  inspected: 'Inspected', installed: 'Installed', replaced: 'Replaced', fittings: 'Fittings', consumables: 'Consumables', 'not-fitted': 'Not fitted'
};
/** The heading a line from before CO-8 (no group) is shown under: what the card always called them. */
export const JOB_CARD_MATERIAL_UNGROUPED_LABEL = 'Used';
export const NOT_FITTED_REASONS = ['returned', 'quote', 'not-needed'] as const;
export type NotFittedReason = (typeof NOT_FITTED_REASONS)[number];
export const NOT_FITTED_REASON_LABEL: Record<NotFittedReason, string> = { returned: 'Returned', quote: 'Proposed for quote', 'not-needed': 'Not needed' };
/** The short word for the choice (the phone at 390 px). */
export const NOT_FITTED_REASON_SHORT: Record<NotFittedReason, string> = { returned: 'Returned', quote: 'For quote', 'not-needed': 'Not needed' };
/** The groups that are stock usage. Inspected and not fitted never are. */
export const STOCK_MATERIAL_GROUPS: readonly JobCardMaterialGroup[] = ['installed', 'replaced', 'fittings', 'consumables'];
/** Whether a line is stock usage: one of the four used groups, or a line from before CO-8 (no group: used). */
export function materialIsUsage(m: Pick<JobCardMaterial, 'group'>): boolean {
  return !m.group || STOCK_MATERIAL_GROUPS.includes(m.group);
}
/** A card's lines under their headings, in the card's order of groups (a line with no group last, under "Used"); each
 *  line keeps its place in the list, so a screen can change it. Empty groups are left out. */
export function materialsByGroup<T extends Pick<JobCardMaterial, 'group'>>(lines: T[]): { group: JobCardMaterialGroup | null; label: string; lines: { line: T; index: number }[] }[] {
  const at = lines.map((line, index) => ({ line, index }));
  const out: { group: JobCardMaterialGroup | null; label: string; lines: { line: T; index: number }[] }[] = JOB_CARD_MATERIAL_GROUPS
    .map((g) => ({ group: g as JobCardMaterialGroup | null, label: JOB_CARD_MATERIAL_GROUP_LABEL[g], lines: at.filter((x) => x.line.group === g) }));
  out.push({ group: null, label: JOB_CARD_MATERIAL_UNGROUPED_LABEL, lines: at.filter((x) => !x.line.group || !(JOB_CARD_MATERIAL_GROUPS as readonly string[]).includes(x.line.group)) });
  return out.filter((g) => g.lines.length > 0);
}
/** One line as words: "2 × PP cartridge (PP-10) · Returned". */
export function materialWords(m: JobCardMaterial): string {
  return `${m.qty}${m.unit ? ` ${m.unit}` : ''} × ${m.description}${m.partModel ? ` (${m.partModel})` : ''}${m.group === 'not-fitted' && m.reason ? ` · ${NOT_FITTED_REASON_LABEL[m.reason]}` : ''}`;
}

/** v219.8 (SB218-O5): the dispenser checklist Ops sends with a dispenser service at the customer. */
export interface DispenserCheckDef {
  repairRef: string | null;
  item: string;
  checks: { key: string; label: string }[];
  /** The words the customer signs: all passed or not applicable, or one failed. */
  statements: { pass: string; fail: string };
}
export type DispenserAnswerValue = 'pass' | 'fail' | 'na';
export interface DispenserAnswer { key: string; answer: DispenserAnswerValue; note: string }
export const DISPENSER_ANSWER_LABEL: Record<DispenserAnswerValue, string> = { pass: 'Pass', fail: 'Fail', na: 'Not applicable' };
/** What is still to do on the checks before the card can close; null when every check stands. */
export function dispenserChecksProblem(def: DispenserCheckDef | null | undefined, answers: DispenserAnswer[] | null | undefined): string | null {
  if (!def) return null;
  const by = new Map((answers ?? []).map((a) => [a.key, a]));
  const missing = def.checks.filter((c) => !by.get(c.key)?.answer);
  if (missing.length) return `Answer every check: ${missing.length} left.`;
  const noNote = def.checks.filter((c) => by.get(c.key)?.answer === 'fail' && !String(by.get(c.key)?.note ?? '').trim());
  if (noNote.length) return `Say what is wrong: ${noNote.map((c) => c.label).join(', ')}.`;
  return null;
}
export const dispenserFailed = (def: DispenserCheckDef | null | undefined, answers: DispenserAnswer[] | null | undefined) =>
  (def?.checks ?? []).filter((c) => (answers ?? []).some((a) => a.key === c.key && a.answer === 'fail'))
    .map((c) => ({ ...c, note: String((answers ?? []).find((a) => a.key === c.key)?.note ?? '').trim() }));

export interface JobCard {
  id: string;
  jobCardNo: string;
  orderId: string;
  technicianId: string;
  technicianName: string;
  vehicleRegistration: string | null;
  status: JobCardStatus;
  checkInAt: string | null;
  checkOutAt: string | null;
  totalHours: number | null;
  materials: JobCardMaterial[];
  /** The order items (by id) the technician ticked as replaced or fitted. */
  partsDone: string[];
  jobNotes: string;
  signeeName: string | null;
  customerSignature: string | null;
  technicianSignature: string | null;
  progressEmailSentTo: string | null;
  progressEmailSentAt: string | null;
  /** v99: when Save progress last saved the notes, materials or vehicle; null before. */
  progressSavedAt?: string | null;
  closedAt: string | null;
  /** v219.8 (SB218-O5): the dispenser checks as answered, and the customer's word that they were told of a Fail. */
  dispenserAnswers?: DispenserAnswer[] | null;
  toldOfFail?: boolean | null;
  /** V10.1 CO-1: a call-out's answers, findings and outcome, with the template's name and version. */
  calloutRecord?: import('./callout.js').CalloutRecord | null;
  /** V10.1 CO-1 (§J3): the report as the customer signed it, kept when the card closed. */
  calloutReport?: import('./callout.js').CalloutReport | null;
}

export const JOB_CARD_STATUS_LABEL: Record<JobCardStatus, string> = {
  open: 'Open',
  in_progress: 'In progress',
  closed: 'Closed'
};

export interface DashboardMetrics {
  period: { from: string; to: string };
  collectionRate: number | null;
  bottlesDelivered: number;
  bottlesCollected: number;
  completedStops: number;
  avgBottlesPerDelivery: number | null;
  deliverySpark: number[];
  areaLitres: { name: string; litres: number }[];
  areaRefills: { name: string; count: number }[];
  refillTotal: number;
  exposure: { owing: number; owed: number; square: number; netOut: number };
}

/** Release 13 (the owner, 12 November): an order's invoice and what is left to pay on it, as the office read it.
 *  due: still to take; state: due (take it), paid (nothing to take), account (on account: nothing to take at the door);
 *  awaitingBank: an EFT the office has recorded is waiting for the bank. */
export interface OrderPayment {
  invoice: string;
  due: number;
  total: number;
  state: 'due' | 'paid' | 'account';
  awaitingBank?: boolean;
  /** G6-pay (Ops v219.15): what `invoice` names — an invoice (left out), or the order itself: a dispenser going back with its
      own price and no invoice yet, collected at the door like an invoice. */
  of?: 'order';
}
