/**
 * What was handed over, line by line (v111 — the owner, 7 October: "what was
 * handed over is what is billed").
 *
 * Until v111 every line went back to the office as delivered in full: the
 * phone showed each line as "set by management — not editable" and sent the
 * ordered quantity, so 580 of 600 branded bottles read in the office as 600,
 * and the customer was billed for 20 they never had.
 *
 * Now the driver counts each line. The rules, one place for the phone and the
 * server:
 *
 *   - A bottle order's own line ("18.9L Re-mineralised × 4", or "Collect
 *     empties · …") IS the bottle count, which the phone asks for under
 *     Bottles. It is never asked for twice: its figure is the bottles
 *     delivered (or, on a collection, collected), and it has no cap — a
 *     refill customer may take more than ordered and is billed at their rate.
 *   - Every other line (Branded Water, a product, a pack, a dispenser) is
 *     goods loaded for this order: counted from nought to what was ordered,
 *     never above it.
 *
 * Which line is the bottles: the office marks it (role 'bottles'). An order
 * sent before v111 has no mark; the office has always listed the bottle line
 * first, so the first line of an order that moves bottles is read as it.
 */
import { countText } from './money.js';

export interface LineToCount {
  id: string;
  productName: string;
  qtyOrdered: number;
  role?: 'bottles' | null;
}

export interface LineSaid {
  itemId?: string | null;
  productName: string;
  qtyDelivered: number;
}

export interface LineCounted {
  id: string;
  productName: string;
  qtyOrdered: number;
  qtyDelivered: number;
  bottles: boolean;
}

/** Is this line the bottle count itself? */
export function isBottleLine(lines: LineToCount[], index: number, hasBottles: boolean): boolean {
  if (!hasBottles) return false;
  const line = lines[index];
  if (!line) return false;
  if (line.role === 'bottles') return true;
  const marked = lines.some((l) => l.role === 'bottles');
  return !marked && index === 0;
}

/** The most a line can be counted at: what was ordered, or no limit for the bottles. */
export function lineCap(lines: LineToCount[], index: number, hasBottles: boolean): number | null {
  return isBottleLine(lines, index, hasBottles) ? null : Math.max(0, Math.trunc(lines[index]?.qtyOrdered ?? 0));
}

const clampTo = (n: number, cap: number | null) => {
  const v = Math.max(0, Math.trunc(Number.isFinite(n) ? n : 0));
  return cap === null ? v : Math.min(v, cap);
};

/**
 * Each line with what was handed over. What the phone said is matched to its
 * line by the line's id, then by its wording (an older phone sent only the
 * wording); a line the phone did not mention was handed over as ordered, as
 * every completion before v111 said.
 */
export function countHandedOver(
  lines: LineToCount[],
  said: LineSaid[],
  bottles: { hasBottles: boolean; collectOnly: boolean; delivered: number; collected: number }
): LineCounted[] {
  const used = new Set<number>();
  const find = (line: LineToCount): LineSaid | undefined => {
    let at = said.findIndex((s, i) => !used.has(i) && !!s.itemId && s.itemId === line.id);
    if (at === -1) at = said.findIndex((s, i) => !used.has(i) && !s.itemId && s.productName === line.productName);
    if (at === -1) return undefined;
    used.add(at);
    return said[at];
  };
  return lines.map((line, index) => {
    const bottleLine = isBottleLine(lines, index, bottles.hasBottles);
    const s = find(line);
    const qtyDelivered = bottleLine
      ? clampTo(bottles.collectOnly ? bottles.collected : bottles.delivered, null)
      : clampTo(s ? s.qtyDelivered : line.qtyOrdered, lineCap(lines, index, bottles.hasBottles));
    return { id: line.id, productName: line.productName, qtyOrdered: line.qtyOrdered, qtyDelivered, bottles: bottleLine };
  });
}

/** The goods lines handed over short: "580 of 600". Bottle lines are not short goods. */
export function shortLines(counted: LineCounted[]): { productName: string; ordered: number; handedOver: number; short: number }[] {
  return counted
    .filter((l) => !l.bottles && l.qtyDelivered < l.qtyOrdered)
    .map((l) => ({ productName: l.productName, ordered: l.qtyOrdered, handedOver: l.qtyDelivered, short: l.qtyOrdered - l.qtyDelivered }));
}

/** Was anything handed over or collected at all? A visit that moved nothing is "Couldn't deliver". */
export function anythingHandedOver(counted: LineCounted[], bottles: { hasBottles: boolean; delivered: number; collected: number }): boolean {
  if (bottles.hasBottles && (bottles.delivered > 0 || bottles.collected > 0)) return true;
  return counted.some((l) => l.qtyDelivered > 0);
}

/** "580 of 600" when short, "600" in full, "6 (4 ordered)" when more went (bottles only). */
export function handedOverWords(qtyDelivered: number | null | undefined, qtyOrdered: number): string {
  if (qtyDelivered === null || qtyDelivered === undefined) return String(qtyOrdered);
  if (qtyDelivered === qtyOrdered) return String(qtyDelivered);
  return qtyDelivered < qtyOrdered ? `${qtyDelivered} of ${qtyOrdered}` : `${qtyDelivered} (${qtyOrdered} ordered)`;
}

/* ── v112 (REF-04): packs of water with a refill visit ──────────────
   The office adds packs to a refill visit as a product order of their own
   (so they are accounted for as products), sent to the Refills list. On
   the phone they are one stop with the visit: listed under it, counted on
   its fulfil screen and signed for with it. A pack order is a refill-list
   order that moves no bottles; it goes with the same customer's open
   visit. With no open visit (already done, or moved), it stands alone. */
type Listed = { id: string; customerId: string; kind: string; hasBottles?: boolean; status: string };
const isOpen = (s: string) => s === 'pending' || s === 'in_progress' || s === 'not_delivered';

export function isPackOrder(o: Pick<Listed, 'kind' | 'hasBottles'>): boolean {
  return o.kind === 'refill' && !o.hasBottles;
}

/** The open packs that go with this refill visit. */
export function packsWithVisit<T extends Listed>(visit: Listed, orders: T[]): T[] {
  if (visit.kind !== 'refill' || !visit.hasBottles) return [];
  return orders.filter((o) => o.id !== visit.id && o.customerId === visit.customerId && isPackOrder(o) && isOpen(o.status));
}

/** The open refill visit a pack order goes with, if there is one. */
export function visitForPack<T extends Listed>(pack: Listed, orders: T[]): T | null {
  if (!isPackOrder(pack)) return null;
  return orders.find((o) => o.id !== pack.id && o.customerId === pack.customerId && o.kind === 'refill' && !!o.hasBottles && isOpen(o.status)) ?? null;
}

/* v112 (BW-09): bottled water goes out in packs of 24, and the delivery note
   carries both — "25 packs of 24 (600 bottles)", or "24 packs of 24 + 4
   bottles (580 bottles)" where the count does not fill the last pack. The
   office says it the same way (packsWords in Puriflow Ops). */
export const BOTTLES_PER_PACK = 24;
export function packsWords(bottles: number | null | undefined, per: number = BOTTLES_PER_PACK): string {
  const n = Math.max(0, Math.floor(Number(bottles) || 0));
  const packs = Math.floor(n / per), loose = n % per;
  const total = `${countText(n)} bottle${n === 1 ? '' : 's'}`;
  if (!packs) return total;
  return `${countText(packs)} pack${packs === 1 ? '' : 's'} of ${per}${loose ? ` + ${loose} bottle${loose === 1 ? '' : 's'}` : ''} (${total})`;
}

/* v112 (PROD-03), v113 (DOC-01): who the delivery note and the job card are
   from — the Master Audit spec's block, word for word, on screen, in print
   and in the email: the company in capitals, the address with Gauteng, the
   phone, hello@example.com and the website. The VAT number is printed
   only when there is one. */
export const PURIFLOW_COMPANY = {
  legalName: 'OAMMIGJE INVESTMENTS (PTY) LTD T/A PURIFLOW',
  address: 'St George’s Shopping Centre, Cnr William Nicol & Peter Wenning Rd, Fourways, Gauteng',
  phone: '010 000 0000',
  email: 'hello@example.com',
  web: 'www.puriflow.co.za',
  vatNumber: ''
} as const;
type Company = { legalName: string; address: string; phone: string; email?: string; web: string; vatNumber?: string };
/** The block, one line each, in the spec's order. */
export const companyBlock = (c: Company = PURIFLOW_COMPANY): string[] =>
  [c.legalName, c.address, c.phone, c.email ?? '', c.web, c.vatNumber ? `VAT no. ${c.vatNumber}` : ''].filter(Boolean);
/** The same, on one line, where only one line fits. */
export const companyLine = (c: Company = PURIFLOW_COMPANY): string => companyBlock(c).join(' · ');
