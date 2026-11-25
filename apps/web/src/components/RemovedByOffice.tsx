import { useNavigate } from 'react-router-dom';
import type { Order } from '@puriflow/shared';

/* v107 (the brief of 7 October, DRV-09/10): the office cancelled this job, or recorded the
   visit itself, while it was open on this phone. It cannot be fulfilled here any more —
   nothing is sent — and the driver is told why and taken back to the list. */
export function removedWords(order: Pick<Order, 'closedByOffice'>): { title: string; body: string } {
  return order.closedByOffice
    ? { title: 'This visit was recorded by the office', body: 'The office has already recorded it, so it cannot be completed here. Nothing has been sent from this phone.' }
    : { title: 'This order has been removed by the office', body: 'The office cancelled it while it was open here, so it cannot be completed. Nothing has been sent from this phone.' };
}

export function RemovedByOffice({ order, back = '/run-sheet' }: { order: Pick<Order, 'closedByOffice' | 'reference'>; back?: string }) {
  const navigate = useNavigate();
  const w = removedWords(order);
  return (
    <div className="screen">
      <div className="card stack--sm" role="alert" data-testid="removed-by-office" style={{ borderLeft: '3px solid var(--pf-amber-ink)', padding: 16 }}>
        <div className="kicker">{order.reference}</div>
        <div style={{ font: '600 16px Inter', color: 'var(--pf-ink)' }}>{w.title}</div>
        <div className="muted-text">{w.body} If you have already handed anything over, phone the office.</div>
        <button className="btn btn-primary" onClick={() => navigate(back, { replace: true })} data-testid="removed-back">Back to my list</button>
      </div>
    </div>
  );
}

/* The server's word on whether the job is still open, asked before the visit is signed and
   sent. No signal: null — the completion waits on the phone and the office reconciles it. */
export async function stillOpenOnServer(fetchDetail: () => Promise<{ order: Order }>): Promise<Order | null> {
  try {
    const r = await Promise.race([
      fetchDetail(),
      new Promise<never>((_, no) => setTimeout(() => no(new Error('slow')), 6000))
    ]);
    return r.order;
  } catch {
    return null;
  }
}
