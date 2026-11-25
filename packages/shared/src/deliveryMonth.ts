/**
 * The delivery month — the office's monthly cycle, from the 25th to the
 * 24th, South Africa time (Puriflow Ops: cycleRange / cycleKey — from the
 * 25th the exchange being worked is the next month's).
 *
 * The Driver App's lists show every open job, and of the completed ones
 * only those finished in this delivery month (the office, 30 September):
 * a completed job from last month is history — the customer's history
 * screen and the office keep it — and a list that grew by every job ever
 * done got slower to load and harder to read each month.
 *
 * South Africa keeps UTC+2 all year (no daylight saving), so midnight
 * there is 22:00 UTC the day before.
 */
const SA_OFFSET_MS = 2 * 60 * 60 * 1000;

export interface DeliveryMonth {
  /** The 25th, 00:00 South Africa time: completed work from here on is listed. */
  start: Date;
  /** The next 25th, 00:00 South Africa time (the month runs up to, not including, this). */
  end: Date;
  /** The month the cycle is for, "2026-10" — from 25 September the exchange is October's. */
  key: string;
}

export function deliveryMonth(now: Date = new Date()): DeliveryMonth {
  const sa = new Date(now.getTime() + SA_OFFSET_MS);
  let y = sa.getUTCFullYear();
  let m = sa.getUTCMonth();
  if (sa.getUTCDate() < 25) {
    m -= 1;
    if (m < 0) { m = 11; y -= 1; }
  }
  const start = new Date(Date.UTC(y, m, 25) - SA_OFFSET_MS);
  const end = new Date(Date.UTC(m === 11 ? y + 1 : y, (m + 1) % 12, 25) - SA_OFFSET_MS);
  const ky = m === 11 ? y + 1 : y;
  const km = ((m + 1) % 12) + 1;
  return { start, end, key: `${ky}-${String(km).padStart(2, '0')}` };
}

/* ── A rescheduled order opens on its day (v99); v101: so does one dated for a later day ──
   The office, 1 October: "rescheduled orders can be fulfilled early —
   they must be greyed with 'rescheduled … will be opened on [date]'; a
   same-day reschedule opens." The office sends opensOn (YYYY-MM-DD) with
   an order it moved to a later day; until that day, South Africa time,
   the phone shows it greyed and the server refuses it. */

/** Today in South Africa, YYYY-MM-DD. */
export function saToday(now: Date = new Date()): string {
  return new Date(now.getTime() + SA_OFFSET_MS).toISOString().slice(0, 10);
}

/** The day the order opens, while that is still ahead; null when it is open. */
export function opensLater(opensOn: string | null | undefined, now: Date = new Date()): string | null {
  if (!opensOn || !/^\d{4}-\d{2}-\d{2}/.test(opensOn)) return null;
  const day = opensOn.slice(0, 10);
  return day > saToday(now) ? day : null;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "Rescheduled — opens Tue 7 Oct", or (v101) "Opens Tue 7 Oct" for an order planned for that
 *  day: the same words on every phone and in the office. */
export function opensWords(opensOn: string, why: 'rescheduled' | 'planned' | null = 'rescheduled'): string {
  const d = new Date(`${opensOn.slice(0, 10)}T12:00:00Z`);
  return `${why === 'planned' ? 'Opens' : 'Rescheduled — opens'} ${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}
