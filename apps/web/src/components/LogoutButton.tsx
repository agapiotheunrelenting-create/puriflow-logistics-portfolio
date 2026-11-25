import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../state/authStore';
import { logoutWarnings, signOut } from '../state/signOut';

/**
 * Log out — one tap when there is nothing to lose; when the driver is
 * still on duty or the phone holds work it has not sent, it says so first
 * and offers the way out that keeps it (Home, to go off duty) next to
 * "Log out anyway".
 */
export function LogoutButton({ variant, onClose }: { variant: 'menu' | 'page'; onClose?: () => void }) {
  const navigate = useNavigate();
  const role = useAuthStore((s) => s.driver?.role);
  const [ask, setAsk] = useState<{ onDuty: boolean; lines: string[] } | null>(null);
  const [busy, setBusy] = useState(false);

  const go = async () => {
    setBusy(true);
    await signOut();
    onClose?.();
    navigate('/login', { replace: true });
  };
  const start = async () => {
    if (busy) return;
    setBusy(true);
    const w = await logoutWarnings();
    setBusy(false);
    if (!w.lines.length) return go();
    setAsk(w);
  };

  if (ask) {
    return (
      <div data-testid="logout-confirm" role="alertdialog" aria-label="Log out?" className="stack--sm"
        style={{ padding: variant === 'menu' ? '10px 12px' : 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ font: '600 14px Inter', color: 'var(--pf-ink)' }}>Log out?</div>
        {ask.lines.map((l) => (
          <div key={l} className="muted-text" style={{ color: 'var(--pf-ink-2)' }}>{l}</div>
        ))}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', flexDirection: variant === 'menu' ? 'column' : 'row' }}>
          {ask.onDuty && role === 'driver' && (
            <button className="btn btn-outline-action" onClick={() => { setAsk(null); onClose?.(); navigate('/dashboard'); }}>
              Go to Home
            </button>
          )}
          <button className="btn btn-secondary" onClick={() => { setAsk(null); onClose?.(); }}>Stay signed in</button>
          <button className="btn btn-danger-outline" disabled={busy} onClick={go}>
            {busy ? 'Logging out…' : 'Log out anyway'}
          </button>
        </div>
      </div>
    );
  }
  return (
    <button
      data-testid="logout"
      role={variant === 'menu' ? 'menuitem' : undefined}
      className={variant === 'menu' ? 'menu-item menu-item--danger' : 'btn btn-danger-outline'}
      disabled={busy}
      onClick={start}
    >
      {busy ? 'Logging out…' : 'Log out'}
    </button>
  );
}
