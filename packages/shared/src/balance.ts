/**
 * Bottle-balance sign convention (fixed, approved — see Backend Spec.md §3):
 * positive = customer owes Puriflow bottles; negative = Puriflow owes the
 * customer; zero = square. Every rendering of a balance must go through
 * these helpers so drivers and office always read identical words.
 */

export type BalanceTone = 'brand' | 'red' | 'green';

export function balanceTone(balance: number): BalanceTone {
  if (balance > 0) return 'brand';
  if (balance < 0) return 'red';
  return 'green';
}

/* v99 (the brief of 4 October §5.3): words a driver reads at a glance.
   "Owes" is said only of bottles beyond what the customer is meant to hold;
   a rental's monthly water is the customer's entitlement, never a debt. */
export function balanceText(balance: number): string {
  if (balance > 0) {
    const noun = balance === 1 ? 'bottle' : 'bottles';
    return `Customer owes Puriflow ${balance} ${noun}: ${balance} more of ours than they should hold.`;
  }
  if (balance < 0) {
    const n = -balance;
    const noun = n === 1 ? 'bottle' : 'bottles';
    return `Puriflow still owes this customer ${n} ${noun}.`;
  }
  return 'Balanced — nothing owed either way.';
}

export function balanceShort(balance: number): string {
  if (balance > 0) return `Owes Puriflow ${balance}`;
  if (balance < 0) return `Puriflow owes ${-balance}`;
  return 'Balanced';
}

/**
 * The position after a visit (v99). A rental's first deliveries place the
 * contract's bottles with the customer (`place`, sent by the office): those
 * are held under the contract, not owed, so they leave the balance as it
 * was. Anything delivered beyond them is owed until it comes back. A visit
 * that collected bottles of ours is a swap and places only `placeOnSwap`
 * (v107: a subscription added after the first swap), from what it left
 * behind — the office works the same rule (Puriflow Ops, services/placement.ts).
 */
export function placedOnVisit(delivered: number, collected: number, place = 0, placeOnSwap = 0): number {
  const d = Math.max(0, delivered);
  const k = Math.max(0, collected);
  return k > 0 ? Math.min(Math.max(0, placeOnSwap), Math.max(0, d - k)) : Math.min(Math.max(0, place), d);
}
export function closingBalance(opening: number, delivered: number, collected: number, place = 0, placeOnSwap = 0): number {
  const d = Math.max(0, delivered);
  const k = Math.max(0, collected);
  return opening + d - placedOnVisit(d, k, place, placeOnSwap) - k;
}

/**
 * What the delivered count means against what the office asked for, in one
 * line, for the fulfil screen (v99, §5.3): the contract's own bottles, more
 * than asked for (extra, above the monthly quantity), or fewer (still owed
 * to the customer). Null when it is exactly what was asked for and places
 * nothing.
 */
export function deliveredWords(expected: { deliver: number; collect: number; place?: number; placeOnSwap?: number } | null, delivered: number, collected?: number): string | null {
  if (!expected || expected.deliver <= 0) return null;
  const place = collected === undefined ? Math.min(expected.place ?? 0, delivered)
    : placedOnVisit(delivered, collected, expected.place ?? 0, expected.placeOnSwap ?? 0);
  const asked = expected.deliver;
  const parts: string[] = [];
  if (place > 0) parts.push(`${place} of these are the rental's own bottles, placed with the customer — not owed.`);
  if (delivered > asked) {
    const n = delivered - asked;
    parts.push(`${n} above the ${asked} asked for: extra ${n === 1 ? 'bottle' : 'bottles'} the customer then holds.`);
  } else if (delivered < asked) {
    const n = asked - delivered;
    parts.push(`${n} short of the ${asked} asked for: Puriflow still owes the customer ${n}.`);
  }
  return parts.length ? parts.join(' ') : null;
}

export function balanceNumberLabel(balance: number): string {
  return balance > 0 ? `+${balance}` : String(balance);
}
