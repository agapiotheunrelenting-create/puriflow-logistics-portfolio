/**
 * What a completion still needs before it can be sent — one rule, read
 * by the fulfil screen (to hold the Continue button) and the sign
 * screen (to hold Complete). The server checks the same things and
 * answered 422 after the customer had already signed when the screens
 * disagreed with it (audit 2, F-DRV-14).
 */
export interface CompletionCounts {
  hasBottles: boolean;
  /** The office asked for empties only: nothing to deliver. */
  collectOnly: boolean;
  delivered: number;
  collected: number;
}

/** The bottle count the server will not take, in the driver's words; null when the counts are fine. */
export function countsProblem(c: CompletionCounts): string | null {
  if (!c.hasBottles) return null;
  if (c.collectOnly) return c.collected > 0 ? null : 'Record the number of empties collected before continuing.';
  return c.delivered > 0 ? null : 'Record the number of bottles delivered before continuing.';
}

/** v111: a visit where nothing at all was handed over is "Couldn't deliver", not a delivery. */
export function goodsProblem(c: { hasBottles: boolean; items: { qty: number; bottles?: boolean }[] }): string | null {
  if (c.hasBottles) return null;
  const goods = c.items.filter((i) => !i.bottles);
  if (!goods.length || goods.some((i) => i.qty > 0)) return null;
  return 'Nothing is marked as handed over. If the customer could not take it, use Couldn\'t deliver instead.';
}

export interface CompletionDraftView extends CompletionCounts {
  items: { qty: number; bottles?: boolean }[];
  serviceDue: boolean;
  serviced: boolean | null;
  /** Ops v148: a faulty dispenser collected, and whether a working one was left. */
  faulty?: boolean;
  faultySwapped?: boolean | null;
}

/** Everything still missing on the sign screen, in the order the driver would fix it. */
export function completionMissing(d: CompletionDraftView, ink: { customer: boolean; driver: boolean }): string[] {
  const missing: string[] = [];
  const counts = countsProblem(d);
  if (counts) missing.push(counts.replace(/ before continuing\.$/, '') .replace(/^Record /, '') + ' (go back one step)');
  if (goodsProblem(d)) missing.push('a quantity on at least one item (go back one step)');
  if (d.serviceDue && d.serviced === null) missing.push('whether the dispenser was serviced (go back one step)');
  if (d.faulty && (d.faultySwapped === null || d.faultySwapped === undefined)) missing.push('whether a working dispenser was left (go back one step)');
  if (!ink.customer) missing.push('the customer signature');
  if (!ink.driver) missing.push('your driver signature');
  return missing;
}
