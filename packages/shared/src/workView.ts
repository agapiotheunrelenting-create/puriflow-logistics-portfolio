import { deliveryMonth, opensLater, saToday } from './deliveryMonth.js';

/* ══════════════════════════════════════════════════════════════════
   v113 (DRV-07) — WHAT NEEDS DOING NOW

   The Master Audit spec: "a default view should show what needs to be done
   now/today, including outstanding work from prior days that is still
   actionable. Completed work should move into a completed-history view,
   with today/week/month filters where they genuinely help."

   Three tabs on every list (rentals, refills, Branded Water, products, and
   a technician's two):
     now     open and fulfillable today — including yesterday's not yet done
             and a "couldn't deliver" waiting for the office;
     later   sent early, locked until its day (it greys on the list);
     done    completed — filtered to today, this week (from Monday) or this
             delivery month (from the 25th), the window the lists keep.
   Days are Johannesburg's.
   ══════════════════════════════════════════════════════════════════ */
export type WorkTab = 'now' | 'later' | 'done';
export type DonePeriod = 'today' | 'week' | 'month';

interface Workable { status: string; opensOn?: string | null; completedAt?: string | null }

export function workTabOf(o: Workable, now: Date = new Date()): WorkTab {
  if (o.status === 'completed') return 'done';
  if (opensLater(o.opensOn ?? null, now)) return 'later';
  return 'now';
}

/** Monday of this week, Johannesburg, as YYYY-MM-DD. */
export function saWeekStart(now: Date = new Date()): string {
  const day = saToday(now);
  const d = new Date(`${day}T00:00:00Z`);
  const back = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - back);
  return d.toISOString().slice(0, 10);
}

export function doneWithin(o: Workable, period: DonePeriod, now: Date = new Date()): boolean {
  if (o.status !== 'completed') return false;
  if (period === 'month') return true;
  if (!o.completedAt) return false;
  const day = saToday(new Date(o.completedAt));
  if (period === 'today') return day === saToday(now);
  return day >= saWeekStart(now) && day <= saToday(now);
}

export function workCounts<T extends Workable>(list: T[], now: Date = new Date()): Record<WorkTab, number> {
  const out: Record<WorkTab, number> = { now: 0, later: 0, done: 0 };
  for (const o of list) out[workTabOf(o, now)]++;
  return out;
}

export function inWorkView<T extends Workable>(o: T, tab: WorkTab, period: DonePeriod, now: Date = new Date()): boolean {
  const t = workTabOf(o, now);
  if (t !== tab) return false;
  return tab !== 'done' || doneWithin(o, period, now);
}

/* The delivery month's first day, for the "This month" words. */
export const doneMonthStart = (now: Date = new Date()) => saToday(deliveryMonth(now).start);

/* v113 (CHAT-01): the branches a field login can belong to — the office's two. */
export const FIELD_BRANCHES = ['Dainfern', 'Ferndale'] as const;
