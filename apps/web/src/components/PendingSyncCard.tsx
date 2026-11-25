import { useEffect, useState } from 'react';
import { usePendingCompletions, retryRefusedCompletion, discardRefusedCompletion, retryRefusedNotDelivered, discardRefusedNotDelivered } from '../state/offlineQueue';
import { usePendingJobCards, retryRefusedJobCard, discardRefusedJobCard } from '../state/jobCardOfflineQueue';

/**
 * What the phone is still holding: completions and job-card work that
 * could not be sent yet. Two kinds of row —
 *   waiting  no connection yet; sent by itself the moment there is one;
 *   refused  the server answered and said no (the office cancelled the
 *            order, the sign-in lapsed, a figure it will not take). The
 *            signed record is kept here, not thrown away, until the
 *            driver retries or, once the office has it another way,
 *            drops it on purpose.
 * G1 (16 November): a third kind, held — kept for someone else who was
 * signed in on this phone. Shown on every home screen, driver's or
 * technician's, with whose it is; sent only when they sign in here.
 * Absent when there is nothing to show.
 */
export function PendingSyncCard({ kind }: { kind: 'driver' | 'technician' }) {
  const completions = usePendingCompletions((s) => s.pending);
  const refreshCompletions = usePendingCompletions((s) => s.refresh);
  const jobCards = usePendingJobCards((s) => s.pending);
  const refreshJobCards = usePendingJobCards((s) => s.refresh);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    void refreshCompletions();
    void refreshJobCards();
  }, [refreshCompletions, refreshJobCards]);

  const completionRows = completions.map((c) => c.kind === 'not-delivered'
    ? { id: `nd-${c.orderId}`, what: `Couldn't deliver · order …${c.orderId.slice(-6)}`, refused: c.refused, held: c.held, keptFor: c.keptFor,
        retry: () => retryRefusedNotDelivered(c.orderId), discard: () => discardRefusedNotDelivered(c.orderId) }
    : { id: c.orderId, what: c.label ?? `Order …${c.orderId.slice(-6)}`, refused: c.refused,
        held: c.held, keptFor: c.keptFor, retry: () => retryRefusedCompletion(c.orderId), discard: () => discardRefusedCompletion(c.orderId) });
  const jobCardRows = jobCards.map((j) => ({ id: j.orderId, what: `Job card …${j.orderId.slice(-6)}`, refused: j.refused,
    held: j.held, keptFor: j.keptFor, retry: () => retryRefusedJobCard(j.orderId), discard: () => discardRefusedJobCard(j.orderId) }));
  const own = (kind === 'driver' ? completionRows : jobCardRows).filter((r) => !r.held);
  /* Kept for someone else: shown whoever is signed in, from both kinds. */
  const held = [...completionRows, ...jobCardRows].filter((r) => r.held);
  const rows = [...own, ...held];
  if (!rows.length) return null;
  const refused = own.filter((r) => r.refused);
  const waiting = own.length - refused.length;

  const retry = async (row: (typeof rows)[number]) => {
    setBusy(row.id); setNote(null);
    const r = await row.retry();
    setBusy(null);
    setNote(r.sent ? `${row.what} sent.` : r.message ?? null);
  };
  const discard = async (row: (typeof rows)[number]) => {
    if (!window.confirm(`Drop the record for ${row.what}? Only do this once the office has it another way. It cannot be got back.`)) return;
    await row.discard();
  };

  return (
    <div className="card" data-testid="pending-sync" style={{ borderLeft: `3px solid ${refused.length ? 'var(--pf-red-ink)' : 'var(--pf-amber-ink)'}` }}>
      <div className="kicker">{refused.length ? 'Needs the office' : own.length ? 'Waiting to send' : 'Kept on this phone'}</div>
      {own.length > 0 && <div className="muted-text" style={{ marginTop: 6 }}>
        {waiting > 0 && `${waiting} record${waiting === 1 ? '' : 's'} will be sent when there is signal. `}
        {refused.length > 0 && `${refused.length} record${refused.length === 1 ? ' was' : 's were'} refused by the server and ${refused.length === 1 ? 'is' : 'are'} kept here — phone the office.`}
      </div>}
      {held.map((row) => (
        <div key={`held-${row.id}`} data-testid="pending-held" style={{ marginTop: 12, paddingTop: 10, borderTop: own.length || row !== held[0] ? '1px solid var(--pf-hairline)' : undefined }}>
          <div style={{ font: '600 14px Inter', color: 'var(--pf-ink)' }}>{row.what}</div>
          <div className="muted-text" style={{ marginTop: 2 }}>
            {row.refused
              ? `Kept for ${row.keptFor || 'the person who did it'}. The server refused it: they sign in on this phone to see why.`
              : `Kept for ${row.keptFor || 'the person who did it'}. Sent when they sign in on this phone.`}
          </div>
        </div>
      ))}
      {refused.map((row) => (
        <div key={row.id} style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--pf-hairline)' }}>
          <div style={{ font: '600 14px Inter', color: 'var(--pf-ink)' }}>{row.what}</div>
          <div className="muted-text" style={{ color: 'var(--pf-red-ink)', marginTop: 2 }}>{row.refused?.message}</div>
          <div className="row" style={{ gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
            <button className="btn btn-outline-action" disabled={busy === row.id} onClick={() => retry(row)}>
              {busy === row.id ? 'Sending…' : 'Try again'}
            </button>
            <button className="btn btn-danger-outline" disabled={busy === row.id} onClick={() => discard(row)}>
              Drop it
            </button>
          </div>
        </div>
      ))}
      {note && <div className="muted-text" style={{ marginTop: 10 }}>{note}</div>}
    </div>
  );
}
