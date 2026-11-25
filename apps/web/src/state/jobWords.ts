import { orderCategoryLabel, type Order } from '@puriflow/shared';

/* ── L2 (V10.1 §4C): how a driver's job is named and ordered ────────
   Kept apart from the screen so the rules are tested on their own (tests/l2-job-words.mjs). */

/* L2 slice 2: a round or refill job says which it is in Ops' own words for its order type (typeLabel: "Monthly
   exchange", "First delivery", "Refill" — the customer's own bottles — "Exchange" — Puriflow's — "Refill & Exchange");
   any other job by its category (branded water, products), never by a type label, so branded water is never a refill. */
export function purposeOf(o: Order): string {
  if (o.kind === 'rental') return o.typeLabel?.trim() || 'Monthly round';
  if (o.kind === 'refill') return o.typeLabel?.trim() || 'Refill & exchange';
  return orderCategoryLabel(o.category);
}

export function quantitiesOf(o: Order): string {
  /* Bottles only for the round and refills (round 2 M-b): branded water and products by their items, never as bottles. */
  const b = o.kind === 'rental' || o.kind === 'refill' ? o.bottlesExpected : null;
  if (b && (b.deliver || b.collect || b.place)) {
    return [b.deliver ? `${b.deliver} full` : '', b.collect ? `${b.collect} empty back` : '', b.place ? `${b.place} placed` : ''].filter(Boolean).join(' · ');
  }
  const items = o.items.filter((i) => i.qtyOrdered > 0);
  if (!items.length) return '';
  const first = `${items[0]!.qtyOrdered} × ${items[0]!.productName}`;
  return items.length > 1 ? `${first} +${items.length - 1} more` : first;
}

export const saToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Johannesburg' });
export const later = (o: Pick<Order, 'opensOn'>, today = saToday()) => !!o.opensOn && o.opensOn > today;
export const dayWords = (d: string) => new Date(`${d}T12:00:00+02:00`).toLocaleDateString('en-ZA', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Africa/Johannesburg' });


/** A job already started first; one moved to a later day last; between them the round in route order (area, then
 *  stop), then Refill & exchange, branded water, products — by list, area and place, never one number that can overlap. */
export function jobOrder(a: { order: Pick<Order, 'status' | 'opensOn'>; list: number; seq: number; i: number },
  b: { order: Pick<Order, 'status' | 'opensOn'>; list: number; seq: number; i: number }): number {
  const key = (j: typeof a) => [j.order.status === 'in_progress' ? 0 : later(j.order) ? 2 : 1, j.list, j.seq, j.i];
  const x = key(a), y = key(b);
  for (let k = 0; k < x.length; k++) if (x[k] !== y[k]) return x[k]! - y[k]!;
  return 0;
}
