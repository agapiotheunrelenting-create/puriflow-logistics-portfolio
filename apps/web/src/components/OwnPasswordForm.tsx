import { useState, type ReactNode } from 'react';
import { passwordProblem } from '@puriflow/shared';
import { changeOwnPassword } from '../api/endpoints';
import { ApiError } from '../api/client';
import { useAuthStore } from '../state/authStore';

/**
 * Choose your own password — the same form as Puriflow Ops: the new one
 * twice, "Show what I type", and the rule (at least 8 characters, not an
 * obvious one, not containing your login code) said before the server has
 * to refuse it.
 *
 * `current` is the password just typed at sign-in, when there is one; the
 * form asks for it otherwise (the Account screen, or a sign-in step the
 * phone came back to after going to sleep).
 */
export function OwnPasswordForm({
  current: known,
  given,
  loginCode,
  intro,
  submitLabel,
  onDone
}: {
  current?: string;
  /** The password being replaced was set for them (the sign-in step), not chosen by them. */
  given?: boolean;
  loginCode?: string;
  intro: ReactNode;
  submitLabel: string;
  onDone: () => void;
}) {
  /* v136: the owner keeps the passwords chosen (the server says whether), so this says so. */
  const [current, setCurrent] = useState('');
  const [np, setNp] = useState('');
  const [np2, setNp2] = useState('');
  const [show, setShow] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const was = known || current;

  const hint = np ? passwordProblem(np, loginCode) : null;
  const mismatch = np2.length > 0 && np !== np2;

  async function save() {
    if (busy) return;
    setErr('');
    if (!was) return setErr('Enter your current password.');
    const problem = passwordProblem(np, loginCode);
    if (problem) return setErr(problem);
    if (np !== np2) return setErr('The two new passwords are not the same.');
    if (np === was) return setErr(given ? 'Choose a password different from the one you were given.' : 'Choose a password different from the one you have now.');
    setBusy(true);
    try {
      await changeOwnPassword(was, np);
      setCurrent(''); setNp(''); setNp2('');
      onDone();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Could not reach the server. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }
  const onEnter = (e: React.KeyboardEvent) => { if (e.key === 'Enter') void save(); };
  const type = show ? 'text' : 'password';

  return (
    <div className="stack" style={{ gap: 18 }} data-testid="own-password-form">
      {intro}
      {!known && (
        <div className="field">
          <label className="kicker" htmlFor="pw-current">Current password</label>
          <input id="pw-current" className="input" style={{ minHeight: 52 }} type={type} autoComplete="current-password"
            value={current} onChange={(e) => { setCurrent(e.target.value); setErr(''); }} onKeyDown={onEnter} />
        </div>
      )}
      <div className="field">
        <label className="kicker" htmlFor="pw-new">New password</label>
        <input id="pw-new" className="input" style={{ minHeight: 52 }} type={type} autoComplete="new-password" autoFocus={!!known}
          value={np} onChange={(e) => { setNp(e.target.value); setErr(''); }} onKeyDown={onEnter} />
        <div className="muted-text" aria-live="polite" style={hint ? { color: 'var(--pf-amber-ink)' } : undefined}>
          {hint ?? 'At least 8 characters. Not your login code, and not one anyone would guess first.'}
        </div>
      </div>
      <div className="field">
        <label className="kicker" htmlFor="pw-again">New password again</label>
        <input id="pw-again" className="input" style={{ minHeight: 52 }} type={type} autoComplete="new-password"
          value={np2} onChange={(e) => { setNp2(e.target.value); setErr(''); }} onKeyDown={onEnter} />
        {mismatch && <div className="muted-text" style={{ color: 'var(--pf-amber-ink)' }}>Not the same as the first one yet.</div>}
      </div>
      <label className="muted-text" style={{ display: 'flex', gap: 10, alignItems: 'center', cursor: 'pointer', minHeight: 32 }}>
        <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} style={{ width: 20, height: 20 }} />
        Show what I type
      </label>
      {err && (
        <div role="alert" style={{ border: '1px solid var(--pf-red-line)', background: 'var(--pf-red-bg)', borderRadius: 8, padding: '12px 14px', font: '500 13px/1.45 Inter', color: 'var(--pf-red-ink)' }}>
          {err}
        </div>
      )}
      <button className="btn btn-primary" disabled={busy || !np || !np2 || !was} onClick={save}>
        {busy ? 'Saving…' : submitLabel}
      </button>
    </div>
  );
}
