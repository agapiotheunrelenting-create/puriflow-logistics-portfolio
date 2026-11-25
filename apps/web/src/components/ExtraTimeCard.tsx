import { useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import { askExtraTime, askExtraTimeInApp, extraTimeState, extraTimeStatus, type ExtraTimeAsk } from '../api/endpoints';

/**
 * v219.8 (P1-8): refused for the hour, the sign-in screen offers to ask Management for time — 30 minutes, 1 hour or
 * 2 hours, with why — as the office's own after-hours time works. The answer comes from Puriflow Ops; a yes lets this
 * login sign in until it runs out.
 */
const SPANS = [{ m: 30, label: '30 min' }, { m: 60, label: '1 hour' }, { m: 120, label: '2 hours' }];
const clock = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Johannesburg' }) : '');

export function ExtraTimeCard({ proof, onSignIn, inApp = false }: { proof?: string; onSignIn?: () => void; inApp?: boolean }) {
  const [minutes, setMinutes] = useState(30);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [held, setHeld] = useState<{ id: string; token: string } | null>(null);
  const [ask, setAsk] = useState<ExtraTimeAsk | null>(null);

  useEffect(() => {
    if (!held) return undefined;
    let live = true;
    const read = () => extraTimeStatus(held.id, held.token).then((r) => { if (live) setAsk(r.ask); }).catch(() => { /* tried again */ });
    read();
    const t = setInterval(read, 10_000);
    return () => { live = false; clearInterval(t); };
  }, [held]);

  async function send() {
    setErr('');
    if (reason.trim().length < 3) return setErr('Say in a few words what you need to finish.');
    setBusy(true);
    try { setHeld(inApp ? await askExtraTimeInApp(minutes, reason.trim()) : await askExtraTime(proof ?? '', minutes, reason.trim())); }
    catch (e) { setErr(e instanceof ApiError ? e.message : 'Could not reach the server. Check your connection and try again.'); }
    finally { setBusy(false); }
  }

  const box = { border: '1px solid var(--pf-border-strong)', background: 'var(--pf-surface)', borderRadius: 10, padding: '14px 16px', display: 'grid', gap: 12 } as const;
  if (held) {
    const st = ask?.status ?? 'pending';
    return (
      <div style={box} data-testid="extra-time" data-status={st} role="status">
        <div className="kicker">Extra time</div>
        {st === 'pending' && <div style={{ font: '500 14px/1.5 Inter' }}>Waiting for Management to answer.</div>}
        {st === 'approved' && (<>
          <div style={{ font: '600 15px/1.5 Inter', color: 'var(--pf-green-ink, var(--pf-brand))' }} data-testid="extra-time-until">
            Until {clock(ask?.until ?? null)}{ask?.answeredBy ? ` · ${ask.answeredBy}` : ''}</div>
          {!inApp && <button className="btn btn-primary" data-testid="extra-time-signin" onClick={onSignIn}>Sign in</button>}
        </>)}
        {st === 'declined' && <div style={{ font: '500 14px/1.5 Inter', color: 'var(--pf-red-ink)' }}>{ask?.answeredBy ?? 'Management'} said no{ask?.note ? `: ${ask.note}` : '.'}</div>}
        {(st === 'expired' || st === 'ended') && <div style={{ font: '500 14px/1.5 Inter' }}>{st === 'ended' ? 'The time was ended.' : 'Nobody answered in 30 minutes. Call Management if it cannot wait.'}</div>}
      </div>
    );
  }
  return (
    <div style={box} data-testid="extra-time">
      <div className="kicker">Ask for more time</div>
      <div role="group" aria-label="How long" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
        {SPANS.map((s) => (
          <button key={s.m} type="button" className="btn" aria-pressed={minutes === s.m} data-testid={`extra-time-${s.m}`} onClick={() => setMinutes(s.m)}
            style={{ minHeight: 44, width: '100%', font: '600 14px Inter', borderRadius: 8, border: `1.5px solid ${minutes === s.m ? 'var(--pf-brand)' : 'var(--pf-border-strong)'}`,
              background: minutes === s.m ? 'var(--pf-inset)' : 'var(--pf-surface)', color: minutes === s.m ? 'var(--pf-brand)' : 'var(--pf-ink)' }}>{s.label}</button>
        ))}
      </div>
      <textarea className="input" rows={2} maxLength={300} placeholder="What you need to finish" aria-label="What you need to finish" data-testid="extra-time-reason"
        value={reason} onChange={(e) => { setReason(e.target.value); setErr(''); }} />
      {err && <div role="alert" style={{ font: '500 13px/1.45 Inter', color: 'var(--pf-red-ink)' }}>{err}</div>}
      <button className="btn btn-primary" disabled={busy} onClick={send} data-testid="extra-time-send">{busy ? 'Sending…' : 'Ask Management'}</button>
    </div>
  );
}

/**
 * In the app, in the last minutes before the close (a job still open at 18:50): said once, with the one way on. Hidden
 * at every other time, and once a yes is running.
 */
export function ExtraTimeBanner({ role }: { role: string | undefined }) {
  const [state, setState] = useState<{ closesInMinutes: number; askBeforeMinutes: number; until: string | null } | null>(null);
  const [open, setOpen] = useState(false);
  const restricted = role === 'driver' || role === 'technician' || role === 'coordinator' || role === 'workshop';
  useEffect(() => {
    if (!restricted) return undefined;
    let live = true;
    const read = () => extraTimeState().then((s) => { if (live) setState(s); }).catch(() => { /* next minute */ });
    read();
    const t = setInterval(read, 60_000);
    return () => { live = false; clearInterval(t); };
  }, [restricted]);
  if (!restricted || !state || state.until || state.closesInMinutes <= 0 || state.closesInMinutes > state.askBeforeMinutes) return null;
  return (
    <div className="no-print" data-testid="extra-time-banner" style={{ margin: '8px 12px 0', border: '1px solid var(--pf-amber-line, var(--pf-border-strong))', background: 'var(--pf-amber-bg, var(--pf-inset))',
      borderRadius: 10, padding: '10px 12px', display: 'grid', gap: 8 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <span style={{ font: '600 13.5px/1.4 Inter', color: 'var(--pf-amber-ink)', flex: '1 1 160px' }}>The app closes in {state.closesInMinutes} min</span>
        {!open && <button className="btn btn-secondary" style={{ width: 'auto', minHeight: 40 }} data-testid="extra-time-open" onClick={() => setOpen(true)}>Ask for more time</button>}
      </div>
      {open && <ExtraTimeCard inApp />}
    </div>
  );
}
