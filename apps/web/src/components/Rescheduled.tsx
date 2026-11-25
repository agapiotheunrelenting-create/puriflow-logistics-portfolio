import { opensLater, opensWords } from '@puriflow/shared';
import type { OpensWhy } from '@puriflow/shared';

/* v99 — the office, 1 October: "rescheduled orders can be fulfilled early.
   They must be greyed with 'rescheduled … will be opened on [date]', in
   every section including product orders; a same-day reschedule opens."
   v101 — the office, 5 October: "lock future-dated orders": a job dated
   for a later day is held the same way, "Opens [date]".
   The office sends the day (opensOn) and why (opensWhy); until the day
   comes, South Africa time, the job is shown greyed with this line and its
   buttons are off — the Driver App's server refuses it too. */
export const lockedUntil = (order: { opensOn?: string | null; status?: string }) =>
  order.status === 'completed' || order.status === 'cancelled' ? null : opensLater(order.opensOn ?? null);

export function RescheduledChip({ day, why }: { day: string; why?: OpensWhy | null }) {
  return (
    <span className="chip chip--rescheduled" data-testid="rescheduled-chip" data-why={why ?? 'rescheduled'}>
      {opensWords(day, why ?? 'rescheduled')}
    </span>
  );
}

/* On a job's own screen: why its buttons are off, and when they come on. */
export function RescheduledNote({ day, why }: { day: string; why?: OpensWhy | null }) {
  return (
    <div className="rescheduled-note" role="status" data-testid="rescheduled-note" data-why={why ?? 'rescheduled'}>
      <div style={{ font: '600 14px Inter' }}>{opensWords(day, why ?? 'rescheduled')}</div>
      <div style={{ font: '400 13px/1.45 Inter', marginTop: 3 }}>
        {why === 'planned' ? 'The office planned this job for that day.' : 'The office moved this job to that day.'}{' '}
        It cannot be done before then — it opens here by itself on the day.
        If the customer asks for it sooner, phone the office to move it to today.
      </div>
    </div>
  );
}
