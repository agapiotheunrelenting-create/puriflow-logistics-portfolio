import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../state/authStore';
import { logout } from '../api/endpoints';

const time = (iso: string) => new Date(iso).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Johannesburg' });

/** Close a worker's view: the server forgets it, and the manager's own session comes back. */
export async function closeView(): Promise<void> {
  const { refreshToken, viewing } = useAuthStore.getState();
  if (!viewing) return;
  if (refreshToken) await logout(refreshToken).catch(() => undefined);
  useAuthStore.getState().endView();
}

/**
 * Ops v192.11: while Management has a worker's view open on this device — whose view it is, that it only reads, when
 * it ends, and Close. At the end of the hour it closes by itself.
 */
export function ViewBanner() {
  const viewing = useAuthStore((s) => s.viewing);
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const close = async () => {
    setBusy(true);
    await closeView();
    setBusy(false);
    navigate('/mgmt/passwords', { replace: true });
  };
  useEffect(() => {
    if (!viewing) return undefined;
    const ms = new Date(viewing.until).getTime() - Date.now();
    const t = setTimeout(() => { void close(); }, Math.max(0, Math.min(ms, 2 ** 31 - 1)));
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewing?.until]);
  if (!viewing) return null;
  return (
    <div className="no-print" data-testid="view-banner" role="status"
      style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '8px 14px', background: 'var(--pf-amber-bg)',
        borderBottom: '1px solid var(--pf-amber-line)', color: 'var(--pf-amber-ink)', font: '600 13px Inter' }}>
      <span style={{ flex: '1 1 220px' }}>{viewing.name}&rsquo;s view · read-only · until {time(viewing.until)}</span>
      <button className="btn btn-primary" data-testid="view-close" disabled={busy} onClick={close} style={{ minHeight: 34, padding: '4px 14px' }}>Close</button>
    </div>
  );
}
