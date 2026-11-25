import { useEffect, useRef, useState } from 'react';
import { getUndertaking, logout, saveMyEmail, signUndertaking, type Undertaking } from '../api/endpoints';
import { ApiError } from '../api/client';
import { useAuthStore } from '../state/authStore';
import { SignaturePad, type SignaturePadHandle } from '../components/SignaturePad';
import { trainingUiWanted, useTrainingStore } from '../training/store';

/**
 * v136 — before first use (the owner, 18 October), as in Puriflow Ops: the confidentiality undertaking (read,
 * ticked, the full name typed, signed with a finger), then their own email so a forgotten password is reset by
 * it. A manager must give an email; a driver or technician may leave it for later. Nothing else opens first;
 * "Not now" signs out. A new version of the undertaking is signed again.
 */
const SKIP_KEY = 'puriflow:email-later';
const skippedRecently = (id: string) => {
  try { const t = Number(localStorage.getItem(`${SKIP_KEY}:${id}`) || 0); return Date.now() - t < 30 * 24 * 3_600_000; } catch { return false; }
};

/** Whether this login still has a step to do before the app (an email left for later is not asked again for 30 days). */
export function firstUsePending(): boolean {
  const { firstUse, driver } = useAuthStore.getState();
  if (!firstUse || !driver) return false;
  return !!firstUse.undertaking || (firstUse.email && (firstUse.emailRequired || !skippedRecently(driver.id)));
}

export function FirstUseScreen() {
  const driver = useAuthStore((s) => s.driver);
  const firstUse = useAuthStore((s) => s.firstUse);
  const setFirstUse = useAuthStore((s) => s.setFirstUse);
  const clear = useAuthStore((s) => s.clear);
  const [text, setText] = useState<Undertaking | null>(null);
  const [agreed, setAgreed] = useState(false);
  /* Empty (the owner, 19 October): the login's name is not always the person signing; each types their own. */
  const [name, setName] = useState('');
  const [ink, setInk] = useState(false);
  const [email, setEmail] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const pad = useRef<SignaturePadHandle>(null);
  const step = firstUse?.undertaking ? 'undertaking' : 'email';
  /* v140 (the owner, 19 October: "a glimpse of the app … before going into the training"): this login's tutorial
     progress is read now, while they sign, so the welcome is ready the moment the app opens; and until it is, its
     backdrop covers the app (TrainingWelcome). */
  useEffect(() => {
    if (!driver?.id) return;
    useTrainingStore.getState().markFirstUse();
    if (trainingUiWanted()) void useTrainingStore.getState().load(driver.id);
  }, [driver?.id]);
  useEffect(() => {
    if (step !== 'undertaking') return;
    let on = true;
    getUndertaking().then((t) => { if (on) setText(t); }).catch((e) => { if (on) setErr(e instanceof ApiError ? e.message : 'Could not reach the server.'); });
    return () => { on = false; };
  }, [step]);
  if (!driver || !firstUse) return null;
  const nameOk = name.trim().replace(/\s+/g, ' ').split(' ').length >= 2 && name.trim().length >= 4;
  const fail = (e: unknown) => setErr(e instanceof ApiError ? e.message : 'Could not reach the server. Check your connection and try again.');
  const sign = async () => {
    if (busy || !text || !pad.current) return;
    /* Ops v137 (19 October: "they can't sign and continue"): the button was greyed until all three were done,
       so a one-word name left people stuck with no reason. Now it says what is missing. */
    if (!agreed) { setErr('Tick that you have read and agree.'); return; }
    if (!nameOk) { setErr('Type your first name and surname.'); return; }
    if (!ink) { setErr('Sign in the box with your finger.'); return; }
    setBusy(true); setErr('');
    try {
      await signUndertaking({ version: text.version, fullName: name, signature: pad.current.toDataURL(), agreed: true });
      setFirstUse({ ...firstUse, undertaking: null });
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const saveEmail = async () => {
    if (busy) return;
    setBusy(true); setErr('');
    try { await saveMyEmail(email.trim()); setFirstUse({ ...firstUse, email: false }); }
    catch (e) { fail(e); } finally { setBusy(false); }
  };
  const later = () => {
    try { localStorage.setItem(`${SKIP_KEY}:${driver.id}`, String(Date.now())); } catch { /* asked again next time */ }
    setFirstUse({ ...firstUse, email: false });
  };
  const signOut = async () => {
    const { refreshToken } = useAuthStore.getState();
    if (refreshToken) await logout(refreshToken).catch(() => undefined);
    clear();
  };
  return (
    <div data-testid="first-use" data-step={step} style={{ minHeight: '100dvh', padding: '28px 16px 32px', display: 'grid', placeItems: 'start center',
      background: 'radial-gradient(120% 90% at 50% 12%, #12506B 0%, #0B2F45 46%, #06182A 100%)' }}>
      <div className="card stack" role="dialog" aria-modal="true" aria-labelledby="first-use-title"
        style={{ width: '100%', maxWidth: 620, gap: 14, padding: '22px 20px', background: 'var(--pf-surface)', borderRadius: 16, boxShadow: '0 24px 60px rgba(6,18,30,0.45)' }}>
        <div id="first-use-title" style={{ font: '700 21px/1.25 Inter', color: 'var(--pf-brand)' }}>
          {step === 'undertaking' ? (text?.title ?? 'Confidentiality undertaking') : 'Your email'}</div>
        {step === 'undertaking' ? (!text ? <div className="muted-text">{err || 'Loading…'}</div> : (<>
          <div className="muted-text" style={{ fontSize: 12 }}>Version {text.version}</div>
          <div style={{ font: '400 15px/1.6 Inter', color: 'var(--pf-ink)' }}>{text.intro}</div>
          <ol data-testid="undertaking-points" style={{ margin: 0, paddingLeft: 22, display: 'grid', gap: 8, font: '400 14.5px/1.6 Inter', color: 'var(--pf-ink)' }}>
            {text.points.map((p) => <li key={p}>{p}</li>)}
          </ol>
          <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer', background: 'var(--pf-inset)', border: '1px solid var(--pf-border)', borderRadius: 10, padding: '12px 13px' }}>
            <input type="checkbox" data-testid="undertaking-agree" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} style={{ width: 20, height: 20, marginTop: 2 }} />
            <span style={{ font: '600 14.5px/1.5 Inter', color: 'var(--pf-ink)' }}>{text.confirm}</span>
          </label>
          <div className="field">
            <label className="kicker" htmlFor="undertaking-name">Your full name</label>
            <input id="undertaking-name" className="input" data-testid="undertaking-name" autoComplete="name" maxLength={120} value={name}
              placeholder="First name and surname" onChange={(e) => { setName(e.target.value); setErr(''); }} />
          </div>
          <div data-testid="undertaking-pad"><SignaturePad ref={pad} label="Your signature" onInkChange={setInk} /></div>
          {err && <div role="alert" style={{ color: 'var(--pf-red-ink)', font: '500 13px/1.45 Inter' }}>{err}</div>}
          <button className="btn btn-primary" data-testid="undertaking-sign" disabled={busy} onClick={sign}>
            {busy ? 'Saving…' : 'I confirm: sign and continue'}</button>
        </>)) : (<>
          <div className="muted-text">For resetting your password if you forget it.</div>
          <div className="field">
            <label className="kicker" htmlFor="first-email">Email</label>
            <input id="first-email" className="input" type="email" data-testid="first-email-input" autoComplete="email" maxLength={160} value={email}
              onChange={(e) => { setEmail(e.target.value); setErr(''); }} />
          </div>
          {err && <div role="alert" style={{ color: 'var(--pf-red-ink)', font: '500 13px/1.45 Inter' }}>{err}</div>}
          <button className="btn btn-primary" data-testid="first-email-save" disabled={busy || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())} onClick={saveEmail}>
            {busy ? 'Saving…' : 'Save and continue'}</button>
          {!firstUse.emailRequired && <button className="btn btn-ghost" data-testid="first-email-later" onClick={later}>Later</button>}
        </>)}
        <button className="btn btn-ghost" data-testid="first-use-out" onClick={signOut}>Not now, sign me out</button>
      </div>
    </div>
  );
}
