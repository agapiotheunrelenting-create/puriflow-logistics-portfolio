import { useState } from 'react';
import { notDeliveredReasonsFor, type NotDeliveredReason } from '@puriflow/shared';
import { ApiError } from '../api/client';
import { submitNotDelivered } from '../state/offlineQueue';
import { askOfficeToCall } from '../api/endpoints';
import { isNoConnection } from '../state/offlineCopy';

/**
 * "Couldn't deliver" (v96).
 *
 * The office, 1 October: drivers say whether a delivery was fulfilled or
 * not, with a reason — "the customer did not answer the phone to open the
 * gate for us via the security gate, so we left." One tap for the reason,
 * a few words if it was something else, and the order goes back to the
 * office, who are told at once and set a new day. With no signal it waits
 * on the phone and goes when there is.
 *
 * v105: drivers never carry customers' phone numbers, so "phone the
 * customer" is the office's job: Ask the office to call them tells the
 * office at once, with the number on their side, while the driver waits.
 */
import { useBackLayer } from '../hooks/useBackLayer';
export function NotDeliveredSheet({
  orderId,
  customerName,
  kind = null,
  onDone,
  onCancel
}: {
  orderId: string;
  customerName: string;
  /* Ops v217.7 (W69): a rental's order also offers "Refilled with another company". */
  kind?: string | null;
  onDone: (r: { reason: NotDeliveredReason; note: string | null; queued: boolean }) => void;
  onCancel: () => void;
}) {
  /* v140: Back closes the reasons. */
  useBackLayer(true, onCancel);
  const [reason, setReason] = useState<NotDeliveredReason | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const needsWords = reason === 'other' && note.trim().length < 3;
  const [call, setCall] = useState<{ state: 'idle' | 'asking' | 'asked' | 'error'; words?: string }>({ state: 'idle' });

  async function askToCall() {
    if (call.state === 'asking') return;
    setCall({ state: 'asking' });
    try {
      const r = await askOfficeToCall(orderId);
      const at = new Date(r.at).toLocaleTimeString('en-ZA', { timeZone: 'Africa/Johannesburg', hour: '2-digit', minute: '2-digit' });
      setCall({ state: 'asked', words: `${r.repeat ? 'Already asked' : 'Asked'} at ${at}. The office is phoning ${customerName}; their answer comes in Team chat. Give it a few minutes before you choose a reason.` });
    } catch (err) {
      setCall({
        state: 'error',
        words: isNoConnection(err)
          ? 'No signal, so the office could not be asked. Try again when you have signal, or choose a reason below.'
          : err instanceof ApiError ? err.message : 'Could not ask the office. Try again.'
      });
    }
  }

  async function send() {
    if (!reason || needsWords || busy) return;
    setBusy(true);
    setError('');
    try {
      const said = note.trim();
      const r = await submitNotDelivered(orderId, { reason, ...(said ? { note: said } : {}) });
      onDone({ reason, note: said || null, queued: r.queued });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not send it. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card stack" data-testid="not-delivered-sheet" style={{ borderLeft: '3px solid var(--pf-red-line)' }}>
      <div>
        <div className="kicker">Couldn't deliver</div>
        <div style={{ font: '600 16px/1.35 Inter', color: 'var(--pf-ink)', marginTop: 6 }}>Why couldn't you deliver to {customerName}?</div>
        <div className="muted-text" style={{ marginTop: 4 }}>
          The office can phone the customer for you.
        </div>
        <div className="stack--sm" style={{ marginTop: 10 }}>
          <button type="button" className="btn btn-outline-action" onClick={askToCall} disabled={call.state === 'asking' || call.state === 'asked'} data-testid="call-customer">
            {call.state === 'asking' ? 'Asking the office…' : call.state === 'asked' ? 'The office has been asked' : 'Ask the office to call them'}
          </button>
          {call.words && (
            <div role="status" className="muted-text" data-testid="call-customer-words" style={call.state === 'error' ? { color: 'var(--pf-red-ink)' } : undefined}>
              {call.words}
            </div>
          )}
        </div>
      </div>
      <div className="reason-list" role="radiogroup" aria-label="Reason">
        {notDeliveredReasonsFor(kind).map((r) => (
          <button
            key={r.id}
            type="button"
            role="radio"
            aria-checked={reason === r.id}
            className={`reason-btn${reason === r.id ? ' reason-btn--on' : ''}`}
            data-reason={r.id}
            onClick={() => setReason(r.id)}
          >
            <span className="reason-btn__dot" aria-hidden="true" />
            <span>
              <span className="reason-btn__label">{r.label}</span>
              <span className="reason-btn__hint">{r.hint}</span>
            </span>
          </button>
        ))}
      </div>
      <textarea
        className="textarea"
        rows={2}
        aria-label="What happened"
        placeholder={reason === 'other' ? 'Say what happened (needed)' : 'Anything the office should know (optional)'}
        value={note}
        maxLength={300}
        onChange={(e) => setNote(e.target.value)}
      />
      {needsWords && <div className="muted-text" style={{ color: 'var(--pf-red-ink)' }}>A few words, please: what happened?</div>}
      {error && (
        <div role="alert" style={{ border: '1px solid var(--pf-red-line)', background: 'var(--pf-red-bg)', borderRadius: 8, padding: '10px 12px', font: '500 13px/1.45 Inter', color: 'var(--pf-red-ink)' }}>
          {error}
        </div>
      )}
      <button className="btn btn-primary" disabled={!reason || needsWords || busy} onClick={send} data-testid="not-delivered-send">
        {busy ? 'Sending…' : 'Send to the office'}
      </button>
      <button className="btn btn-secondary" onClick={onCancel} disabled={busy}>
        Back — I'll deliver it
      </button>
    </div>
  );
}
