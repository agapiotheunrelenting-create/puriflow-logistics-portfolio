import { asOfText } from '../state/offlineCopy';

/** Said wherever the phone is showing its last copy rather than the server's answer. */
export function OfflineNote({ asOf, what = 'your list' }: { asOf: string | null; what?: string }) {
  if (!asOf) return null;
  return (
    <div className="card" role="status" data-testid="offline-copy"
      style={{ borderLeft: '3px solid var(--pf-amber-line)', background: 'var(--pf-amber-bg)', padding: '11px 14px' }}>
      <div style={{ font: '600 13px Inter', color: 'var(--pf-ink)' }}>No signal · showing {what} as of {asOfText(asOf)}</div>
      <div className="muted-text" style={{ marginTop: 3 }}>
        A delivery you complete now is kept and sent when the signal is back.
      </div>
    </div>
  );
}

/** On a stop or job whose completion is on the phone, waiting for signal. */
export function WaitingChip() {
  return (
    <span className="chip chip--pending" data-testid="stop-waiting">Saved on this phone · waiting to send</span>
  );
}
