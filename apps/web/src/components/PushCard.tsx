import { useEffect, useState } from 'react';
import { disablePush, enablePush, pushState, type PushState } from '../state/push';

/* ── Notifications on this phone ──────────────────────────────────────
   A new job or order reaches the phone as a notification even with the
   app closed. One card, in three places (v98, the office: "create an
   option to enable notifications"): a driver's Home, a technician's day,
   and Account for both. Management's notifications come through Puriflow
   Ops, so this card is not shown to Management. */
export function PushCard({ id, onlyWhenOn = false }: { id?: string; onlyWhenOn?: boolean }) {
  const [push, setPush] = useState<PushState | 'checking'>('checking');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { pushState().then(setPush); }, []);
  async function toggle() {
    setMsg('');
    setBusy(true);
    try {
      if (push === 'on') {
        await disablePush();
        setPush('off');
        return;
      }
      const r = await enablePush();
      if (!r.ok) setMsg(r.reason);
      setPush(await pushState());
    } finally {
      setBusy(false);
    }
  }
  if (push === 'unsupported') return null;
  /* v132: while off, the bar at the top of every screen (PushNudge) asks; here only the way to turn them off. */
  if (onlyWhenOn && push !== 'on') return null;
  return (
    <div className="card" data-testid="push-card" data-state={push} id={id}>
      <div className="row row--between" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div style={{ flex: '1 1 220px', minWidth: 0 }}>
          <div className="kicker">Notifications on this phone</div>
          <div className="muted-text" style={{ marginTop: 4 }} data-testid="push-state">
            {push === 'checking' && 'Checking…'}
            {push === 'on' && 'On.'}
            {push === 'off' && 'Off.'}
            {push === 'denied' && 'The phone has blocked notifications for this app. Allow them in the phone’s settings for this site, then try again.'}
            {push === 'needs-home-screen' && 'On an iPhone, first add the app to the Home Screen (Share → Add to Home Screen) and open it from there; then notifications can be turned on.'}
          </div>
          {msg && <div className="muted-text" role="alert" style={{ color: 'var(--pf-red-ink)', marginTop: 4 }}>{msg}</div>}
        </div>
        {(push === 'on' || push === 'off') && (
          <button className={push === 'on' ? 'btn-outline-action btn' : 'btn btn-primary'} style={{ width: 'auto' }} disabled={busy}
            onClick={toggle} data-testid={push === 'on' ? 'push-off' : 'push-on'}>
            {push === 'on' ? 'Turn off' : 'Turn on notifications'}
          </button>
        )}
      </div>
    </div>
  );
}

/* ── v132: off is never quiet ─────────────────────────────────────────
   The owner, 14 October: phone notifications are "extremely important".
   While they are off on this phone, a bar at the top of every screen of a
   driver or a technician says so, with the button; it goes once they are
   on. Checked again whenever the app comes back to the front. */
export function PushNudge() {
  const [push, setPush] = useState<PushState | 'checking'>('checking');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let live = true;
    const check = () => { pushState().then((s) => { if (live) setPush(s); }); };
    check();
    const onShow = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onShow);
    return () => { live = false; document.removeEventListener('visibilitychange', onShow); };
  }, []);
  if (push === 'checking' || push === 'on' || push === 'unsupported') return null;
  async function turnOn() {
    setBusy(true);
    setMsg('');
    try {
      const r = await enablePush();
      if (!r.ok) setMsg(r.reason);
      setPush(await pushState());
    } finally {
      setBusy(false);
    }
  }
  /* L1 (LOG-11): one compact line, not a bar across every screen — what is wrong, and the one thing to do. Blocked: the
     way to allow them shows on a tap (the phone's settings are the only place it can be changed). */
  /* The consequence stays in the words (it prevents the mistake: missing a job the office sent). */
  const words = push === 'off' ? 'Notifications off · new jobs won’t arrive' : push === 'denied' ? 'Notifications blocked · new jobs won’t arrive'
    : 'Notifications need the Home Screen app';
  const how = push === 'denied' ? 'Phone settings → this app (or Chrome → Site settings) → Notifications → Allow.'
    : push === 'needs-home-screen' ? 'Share → Add to Home Screen, then open the app from its icon.' : '';
  return (
    <div role="status" data-testid="push-nudge" data-state={push} className="no-print"
      style={{ margin: '8px 12px 0', padding: '3px 3px 3px 12px', borderRadius: open || msg ? 12 : 999, background: 'var(--pf-amber-bg)',
        border: '1px solid var(--pf-amber-line)', color: 'var(--pf-amber-ink)', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
        <path d="M18 8a6 6 0 0 0-9.33-5" /><path d="M6.26 6.26A6 6 0 0 0 6 8c0 7-3 9-3 9h14" /><path d="M13.73 21a2 2 0 0 1-3.46 0" /><path d="M3 3l18 18" />
      </svg>
      <span style={{ flex: '1 1 0', minWidth: 0, font: '600 13px/1.3 Inter' }}>{words}</span>
      {push === 'off' && (
        <button className="btn btn-primary" style={{ width: 'auto', minHeight: 44, padding: '0 16px', borderRadius: 999 }} disabled={busy} onClick={turnOn} data-testid="push-nudge-on">
          Turn on
        </button>
      )}
      {how && (
        <button className="btn" style={{ width: 'auto', minHeight: 44, padding: '0 16px', borderRadius: 999, background: 'transparent', color: 'inherit', border: '1px solid var(--pf-amber-line)' }}
          aria-expanded={open} onClick={() => setOpen((o) => !o)} data-testid="push-nudge-how">How</button>
      )}
      {open && how && <div data-testid="push-nudge-steps" style={{ flexBasis: '100%', font: '500 12.5px/1.4 Inter', padding: '0 6px 4px 22px' }}>{how}</div>}
      {msg && <div role="alert" style={{ flexBasis: '100%', font: '500 12px Inter', color: 'var(--pf-red-ink)', padding: '0 6px 4px 22px' }}>{msg}</div>}
    </div>
  );
}
