/**
 * The contract between Puriflow Ops and this app, stated in one place so
 * the two sides cannot drift.
 *
 * ── The sign convention, and why it needs saying out loud ────────────
 *
 * Both systems keep a bottle balance and both were internally
 * consistent — with OPPOSITE signs for the same fact:
 *
 *     Ops  (depositBalance)   positive = PURIFLOW OWES THE CUSTOMER
 *     here (balance.ts)       positive = THE CUSTOMER OWES PURIFLOW
 *
 * Synced naively, every balance in the business would have inverted: a
 * customer holding five of our bottles would have read as us owing them
 * five. Neither convention is wrong and neither is being changed —
 * changing either would ripple through screens and tests that are
 * correct today. Instead the WIRE has one declared convention and each
 * side converts at its own boundary.
 *
 * The wire convention is this app's, because it is already what
 * `notifyOpsFulfillment` sends and what every driver screen reads:
 *
 *     positive = the customer is holding bottles that belong to Puriflow
 *     negative = Puriflow owes the customer bottles
 *     zero     = square
 *
 * Ops converts on the way out and on the way back in. There is a matching
 * pair of helpers on that side and a test asserting a round trip returns
 * the number it started with.
 */
export const WIRE_BALANCE_CONVENTION =
  'positive = customer owes Puriflow; negative = Puriflow owes the customer';

/** Ops' signed balance → the wire. They are exact negations. */
export function opsBalanceToWire(opsBalance: number): number {
  return -opsBalance;
}
/** The wire → Ops' signed balance. */
export function wireBalanceToOps(wireBalance: number): number {
  return -wireBalance;
}

/**
 * Water type. Ops writes the product names the office uses; this app
 * stores two lowercase keys because they are a CHECK constraint.
 */
export function opsWaterToWire(water: string): 'mineralised' | 'alkaline' {
  return /alkaline/i.test(String(water || '')) ? 'alkaline' : 'mineralised';
}

/**
 * Fulfilment. The office decides whether a customer is delivered to or
 * collects from the plant, and it can change at any time — so this
 * travels on every order rather than being a property of the customer
 * frozen at sync time.
 */
export type Fulfilment = 'deliver' | 'collect';
export function opsFulfilmentToWire(value: string | null | undefined): Fulfilment {
  return String(value || 'Deliver').toLowerCase().startsWith('collect') ? 'collect' : 'deliver';
}

/**
 * ── Access hours ─────────────────────────────────────────────────────
 * Drivers and technicians work the day. Outside it, their credentials do
 * not open the app — not hidden, not disabled, refused.
 *
 * Management is exempt: the office reconciles in the evening, and a
 * manager locked out at seven cannot fix a driver who is locked out too.
 *
 * Pinned to a fixed offset rather than the server clock. Render runs
 * UTC; South Africa is UTC+2 year round with no daylight saving, so a
 * server-local check would have fired two hours early every day.
 */
export interface AccessWindow {
  openHour: number;
  closeHour: number;
  tzOffsetHours: number;
}

/** The rule as the office stated it. */
export const DEFAULT_ACCESS_WINDOW: AccessWindow = { openHour: 8, closeHour: 19, tzOffsetHours: 2 };

/** The hour of day in South Africa, whatever the server's own clock is set to. */
export function saHour(now: Date = new Date(), win: AccessWindow = DEFAULT_ACCESS_WINDOW): number {
  return new Date(now.getTime() + win.tzOffsetHours * 3600_000).getUTCHours();
}

/** Roles the window applies to. Management is not one of them. */
export function roleIsTimeRestricted(role: string): boolean {
  return role === 'driver' || role === 'technician' || role === 'coordinator' || role === 'workshop';
}

export function withinAccessWindow(now: Date = new Date(), win: AccessWindow = DEFAULT_ACCESS_WINDOW): boolean {
  const h = saHour(now, win);
  return h >= win.openHour && h < win.closeHour;
}

/** One sentence, used by the API and the sign-in screen alike. */
export function accessWindowMessage(win: AccessWindow = DEFAULT_ACCESS_WINDOW): string {
  return `Driver and technician access is open ${win.openHour}:00–${win.closeHour}:00. Contact the office if you need to work outside these hours.`;
}
