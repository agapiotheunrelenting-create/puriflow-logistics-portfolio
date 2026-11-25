import { useEffect, useState } from 'react';
import { InstallCard } from '../components/InstallCard';
import { runningAsApp } from '../state/install';
import { useNavigate } from 'react-router-dom';
import { askResetCode, keepGivenPassword, listVehicles, login, loginWithCode, logout, resetWithCode, verifyVehicle, type SignedIn, type SignInStep } from '../api/endpoints';
import { passkeyWords, passkeysWork, signInWithPasskey } from '../state/passkey';
import { ApiError } from '../api/client';
import { ExtraTimeCard } from '../components/ExtraTimeCard';
import { useAuthStore } from '../state/authStore';
import { roleHomePath } from '../components/ProtectedRoute';
import { ThemeToggle } from '../components/ThemeToggle';
import { OwnPasswordForm } from '../components/OwnPasswordForm';

type Step = 'signin' | 'password' | 'vehicle' | 'forgot' | 'passkey' | 'code';

export function LoginScreen() {
  const navigate = useNavigate();
  const setSession = useAuthStore((s) => s.setSession);
  const setAccessToken = useAuthStore((s) => s.setAccessToken);
  const endedReason = useAuthStore((s) => s.endedReason);
  const signedIn = useAuthStore((s) => s.driver);
  const choseOwnPassword = useAuthStore((s) => s.choseOwnPassword);
  const clear = useAuthStore((s) => s.clear);

  /* Signed in but still to choose a password (sent back here by the
     route guard, or the phone slept on this step): straight to it. */
  const [step, setStep] = useState<Step>(() => {
    const a = useAuthStore.getState();
    return a.driver && a.mustChoosePassword ? 'password' : 'signin';
  });
  /* Whether choosing a password is one of this sign-in's steps, for "Step 2 of 3". */
  const [choosing, setChoosing] = useState(step === 'password');
  const [loginCode, setLoginCode] = useState('');
  const [pw, setPw] = useState('');
  const [reg, setReg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  /* v219.8 (P1-8): refused for the hour, with the password right: the proof to ask Management for time. */
  const [askProof, setAskProof] = useState<string | null>(null);
  /* v92: at the first sign-in, choose a new password or keep the given one. */
  const [pwWay, setPwWay] = useState<'own' | 'keep'>('own');
  const [keepPw, setKeepPw] = useState('');
  /* v136: a forgotten password, reset by a code sent to the login's own email. */
  const [forgot, setForgot] = useState<{ said: string } | null>(null);
  const [resetCode, setResetCode] = useState('');
  const [np, setNp] = useState('');
  const [np2, setNp2] = useState('');
  /* 25 October: a management login's passkey (or the authorisation code) after the password; the step's token. */
  const [signStep, setSignStep] = useState<SignInStep | null>(null);
  const [authCode, setAuthCode] = useState('');
  /* 25 October: the vehicles a driver taps — the truck and the bakkie — in place of a typed registration. */
  const [vehicles, setVehicles] = useState<{ registration: string; description: string }[] | null>(null);
  useEffect(() => {
    if (step !== 'vehicle' || vehicles !== null) return;
    listVehicles().then((r) => setVehicles(r.vehicles)).catch(() => setVehicles([]));
  }, [step, vehicles]);

  async function sendCode() {
    setErr('');
    if (!loginCode.trim()) return setErr('Enter your login code.');
    setBusy(true);
    try {
      setForgot(await askResetCode(loginCode.trim()));
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Could not reach the server. Check your connection and try again.');
    } finally { setBusy(false); }
  }
  async function resetIt() {
    setErr('');
    if (np !== np2) return setErr('The two new passwords are not the same.');
    setBusy(true);
    try {
      await resetWithCode(loginCode.trim(), resetCode.trim(), np);
      const next = np;
      setForgot(null); setResetCode(''); setNp(''); setNp2('');
      setPw(next);
      setStep('signin');
      await doLogin(next);
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Could not reach the server. Check your connection and try again.');
    } finally { setBusy(false); }
  }

  async function keepIt() {
    const current = pw || keepPw;
    setErr('');
    if (!current) return setErr('Enter the password you were given.');
    setBusy(true);
    try {
      await keepGivenPassword(current);
      setKeepPw('');
      passwordChosen();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Could not reach the server. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  async function doLogin(password?: string) {
    const pw2 = password ?? pw;
    setErr('');
    if (!loginCode.trim()) return setErr('Enter your login code.');
    if (!pw2) return setErr('Enter your password.');
    setBusy(true);
    try {
      const res = await login(loginCode.trim(), pw2);
      if (res.step) {
        setSignStep(res.step);
        setStep(res.step.kind === 'passkey' && passkeysWork() ? 'passkey' : 'code');
        return;
      }
      setAskProof(null);
      finish(res);
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Could not reach the server. Check your connection and try again.');
      const proof = e instanceof ApiError && e.code === 'outside_access_hours' ? (e.detail as { ask?: { proof?: string } } | undefined)?.ask?.proof : undefined;
      setAskProof(proof ?? null);
    } finally {
      setBusy(false);
    }
  }

  /* Signed in: the session, then what comes next — a password to choose, the vehicle, or the app. */
  function finish(res: SignedIn) {
    setSession({
      accessToken: res.accessToken,
      refreshToken: res.refreshToken,
      driver: { ...res.driver, loginCode: loginCode.trim().toUpperCase() },
      mustChoosePassword: !!res.mustChangePassword,
      firstUse: res.firstUse ?? null
    });
    setSignStep(null);
    setAuthCode('');
    if (res.mustChangePassword) {
      setChoosing(true);
      setStep('password');
    } else if (res.requiresVehicleVerification) {
      setStep('vehicle');
    } else {
      navigate(roleHomePath(res.driver.role));
    }
  }

  /* The step lapsed (ten minutes, or five refusals): the password again. */
  function stepEnded(e: unknown) {
    if (e instanceof ApiError && e.code === 'step_gone') { setSignStep(null); setPw(''); setStep('signin'); }
  }
  async function confirmPasskey() {
    if (!signStep) return;
    setErr('');
    setBusy(true);
    try { finish(await signInWithPasskey(signStep.token)); }
    catch (e) { setErr(e instanceof ApiError ? e.message : passkeyWords(e)); stepEnded(e); }
    finally { setBusy(false); }
  }
  async function confirmCode() {
    if (!signStep) return;
    setErr('');
    if (!authCode.trim()) return setErr('Enter the authorisation code.');
    setBusy(true);
    try { finish(await loginWithCode(signStep.token, authCode.trim())); }
    catch (e) { setErr(e instanceof ApiError ? e.message : 'Could not reach the server. Check your connection and try again.'); stepEnded(e); }
    finally { setBusy(false); }
  }

  /* Chosen: a driver goes on to the vehicle; everyone else is in. */
  function passwordChosen() {
    choseOwnPassword();
    setPw('');
    const who = useAuthStore.getState().driver;
    if (!who) return setStep('signin');
    if (who.role === 'driver') setStep('vehicle');
    else navigate(roleHomePath(who.role));
  }

  /* "Not you?" on the password step: this sign-in is dropped, here and on the server. */
  async function startAgain() {
    const { refreshToken } = useAuthStore.getState();
    if (refreshToken) await logout(refreshToken).catch(() => undefined);
    clear();
    setPw('');
    setChoosing(false);
    setStep('signin');
  }

  const stepOf = (n: number) => `Step ${n} of ${choosing && signedIn?.role === 'driver' ? 3 : 2}`;

  async function doVerify(plate = reg) {
    setErr('');
    setBusy(true);
    try {
      const res = await verifyVehicle(plate.trim());
      setAccessToken(res.accessToken, true, res.registration ?? plate.trim().toUpperCase());
      navigate('/dashboard');
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Could not reach the server. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      style={{
        minHeight: '100dvh',
        background: 'var(--pf-surface)',
        padding: '40px 28px 32px',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'stretch',
        alignContent: 'flex-start',
        gap: '34px 48px'
      }}
    >
      <div style={{ flex: '1 1 260px', minWidth: 230, alignSelf: 'stretch', display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 14 }}>
        {/* v99: the Driver App's own logo (the office's of 4 October), above the company's wordmark. */}
        <img data-app-mark="" src="/assets/app-mark.png" alt="" aria-hidden="true" width={60} height={60}
          style={{ width: 60, height: 60, filter: 'drop-shadow(0 6px 14px rgba(6,18,30,0.25))' }} />
        <img data-brand="" data-brand-light="" src="/assets/wordmark.png" alt="Puriflow" style={{ height: 64, width: 190 }} />
        <div data-brand-light="" style={{ height: 1, width: '100%', maxWidth: 280, background: 'linear-gradient(90deg,var(--pf-green),rgba(132,191,63,0))' }} />
        <img data-brand="" data-brand-light="" src="/assets/slogan.png" alt="Drink well, live well" style={{ height: 13, width: 153, opacity: 0.9 }} />
        {/* v106: in dark mode, the office's own white Puriflow logo (7 October), in place of the navy wordmark on a light patch. */}
        <img data-brand-dark="" data-testid="logo-dark" src="/assets/logo-dark.png" alt="Puriflow: Drink well, live well" width={220} height={85}
          style={{ width: 220, height: 85 }} />
        <ThemeToggle variant="plain" />
        <div style={{ flex: 1, minHeight: 20 }} />
      </div>

      <div style={{ flex: '1 1 340px', minWidth: 270, maxWidth: 470 }}>
        {step === 'signin' ? (
          <div className="stack" style={{ gap: 22 }}>
            <div>
              <div style={{ font: '600 22px/1.25 Inter', color: 'var(--pf-brand)' }}>Sign in</div>
            </div>

            {endedReason && (
              <div style={{ border: '1px solid var(--pf-border-strong)', background: 'var(--pf-inset)', borderRadius: 8, padding: '12px 14px', font: '500 13px/1.45 Inter', color: 'var(--pf-ink)' }}>
                {endedReason === 'signed-out'
                  ? 'You have logged out. Sign in again when you are ready.'
                  : endedReason === 'opened-elsewhere'
                  ? 'You were signed out because this app was opened in another window. Only one window can be signed in at a time.'
                  : 'You were signed out because the page was refreshed. On a shared desktop a refresh always ends the session; a tablet going to sleep does not.'}
              </div>
            )}

            {/* Ops v192.11: a real sign-in form, so the phone's or the browser's password manager offers to fill and save
                it (username + current-password). display: contents keeps the screen's own spacing. */}
            <form style={{ display: 'contents' }} data-testid="signin-form" method="post" action="#"
              onSubmit={(e) => { e.preventDefault(); if (!busy) void doLogin(); }}>
            <div className="field">
              <div className="kicker">Login code</div>
              <input
                className="input input--lg"
                style={{ textTransform: 'uppercase', letterSpacing: '.04em' }}
                autoCapitalize="characters"
                placeholder="Your login code"
                id="login-code"
                name="username"
                autoComplete="username"
                value={loginCode}
                onChange={(e) => {
                  setLoginCode(e.target.value.toUpperCase());
                  setErr('');
                }}
              />
            </div>

            <div className="field">
              <div className="kicker">Password</div>
              <input
                className="input"
                style={{ minHeight: 52 }}
                type="password"
                placeholder="Enter your password"
                id="login-password"
                name="password"
                autoComplete="current-password"
                value={pw}
                onChange={(e) => {
                  setPw(e.target.value);
                  setErr('');
                }}
              />
            </div>

            {err && (
              <div style={{ border: '1px solid var(--pf-red-line)', background: 'var(--pf-red-bg)', borderRadius: 8, padding: '12px 14px', font: '500 13px/1.45 Inter', color: 'var(--pf-red-ink)' }}>
                {err}
              </div>
            )}
            <button type="submit" className="btn btn-primary" disabled={busy}>
              Continue
            </button>
            </form>
            {askProof && <ExtraTimeCard proof={askProof} onSignIn={() => { setAskProof(null); void doLogin(); }} />}
            <button className="btn btn-ghost" style={{ alignSelf: 'center' }} data-testid="forgot-open"
              onClick={() => { setErr(''); setForgot(null); setStep('forgot'); }}>Forgot password?</button>
            <InstallCard compact />
            {/* Always here (v88), whether or not the browser offers its install. */}
            <button className="btn btn-ghost" style={{ alignSelf: 'flex-start' }} onClick={() => navigate('/install')} data-testid="login-install-link">
              {runningAsApp() ? 'Put the app on another phone ›' : 'How to install the app ›'}
            </button>
          </div>
        ) : step === 'forgot' ? (
          <div className="stack" style={{ gap: 16 }} data-testid="forgot">
            <div style={{ font: '600 22px/1.25 Inter', color: 'var(--pf-brand)' }}>Reset your password</div>
            <div className="field">
              <div className="kicker">Login code</div>
              <input className="input input--lg" style={{ textTransform: 'uppercase', letterSpacing: '.04em' }} autoCapitalize="characters"
                autoComplete="username" value={loginCode} disabled={!!forgot} data-testid="forgot-code-login"
                onChange={(e) => { setLoginCode(e.target.value.toUpperCase()); setErr(''); }} />
            </div>
            {forgot && (<>
              <div role="status" className="muted-text" data-testid="forgot-said" style={{ lineHeight: 1.55 }}>{forgot.said}</div>
              <div className="field">
                <div className="kicker">Code from the email</div>
                <input className="input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={resetCode} data-testid="forgot-code"
                  onChange={(e) => { setResetCode(e.target.value.replace(/\D/g, '')); setErr(''); }} />
              </div>
              <div className="field">
                <div className="kicker">New password</div>
                <input className="input" type="password" autoComplete="new-password" value={np} data-testid="forgot-new" onChange={(e) => { setNp(e.target.value); setErr(''); }} />
              </div>
              <div className="field">
                <div className="kicker">New password again</div>
                <input className="input" type="password" autoComplete="new-password" value={np2} data-testid="forgot-new2" onChange={(e) => { setNp2(e.target.value); setErr(''); }} />
              </div>
            </>)}
            {err && (
              <div role="alert" style={{ border: '1px solid var(--pf-red-line)', background: 'var(--pf-red-bg)', borderRadius: 8, padding: '12px 14px', font: '500 13px/1.45 Inter', color: 'var(--pf-red-ink)' }}>
                {err}
              </div>
            )}
            {!forgot ? (
              <button className="btn btn-primary" disabled={busy || !loginCode.trim()} onClick={sendCode} data-testid="forgot-send">
                {busy ? 'Sending…' : 'Email me a code'}</button>
            ) : (
              <button className="btn btn-primary" disabled={busy || resetCode.length !== 6 || !np || !np2} onClick={resetIt} data-testid="forgot-reset">
                {busy ? 'Saving…' : 'Reset and sign in'}</button>
            )}
            <button className="btn btn-secondary" onClick={() => { setForgot(null); setErr(''); setStep('signin'); }} data-testid="forgot-back">Back to sign in</button>
          </div>
        ) : step === 'passkey' || step === 'code' ? (
          <div className="stack" style={{ gap: 18 }} data-testid={step === 'passkey' ? 'signin-passkey-step' : 'signin-code-step'}>
            <div>
              <div className="kicker">Step 2 of 2</div>
              <div style={{ font: '600 22px/1.25 Inter', color: 'var(--pf-brand)', marginTop: 6 }}>
                {step === 'passkey' ? 'Confirm it is you' : 'The authorisation code'}
              </div>
            </div>
            {step === 'code' && (
              <div className="field">
                <div className="kicker">Authorisation code</div>
                <input className="input" style={{ minHeight: 52, letterSpacing: '.08em' }} autoCapitalize="characters" autoComplete="one-time-code"
                  value={authCode} data-testid="signin-code" onChange={(e) => { setAuthCode(e.target.value); setErr(''); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') void confirmCode(); }} />
              </div>
            )}
            {err && (
              <div role="alert" style={{ border: '1px solid var(--pf-red-line)', background: 'var(--pf-red-bg)', borderRadius: 8, padding: '12px 14px', font: '500 13px/1.45 Inter', color: 'var(--pf-red-ink)' }}>
                {err}
              </div>
            )}
            {step === 'passkey' ? (
              <button className="btn btn-primary" disabled={busy} onClick={confirmPasskey} data-testid="signin-passkey">
                {busy ? 'Waiting for the device…' : 'Use fingerprint, face or PIN'}
              </button>
            ) : (
              <button className="btn btn-primary" disabled={busy || !authCode.trim()} onClick={confirmCode} data-testid="signin-code-go">
                {busy ? 'Checking…' : 'Continue'}
              </button>
            )}
            {step === 'passkey' && (
              <button className="btn btn-ghost" style={{ alignSelf: 'center' }} disabled={busy} onClick={() => { setErr(''); setStep('code'); }} data-testid="signin-use-code">
                Use the authorisation code instead
              </button>
            )}
            <button className="btn btn-ghost" onClick={() => { setSignStep(null); setAuthCode(''); setErr(''); setPw(''); setStep('signin'); }}>
              Not you? Back to sign in
            </button>
          </div>
        ) : step === 'password' ? (
          <div className="stack" style={{ gap: 14 }} data-testid="choose-password-step">
            <div>
              <div className="kicker">{stepOf(2)}</div>
              <div style={{ font: '600 22px/1.25 Inter', color: 'var(--pf-brand)', marginTop: 6 }}>Your password from now on</div>
              <div className="muted-text" style={{ marginTop: 6 }}>
                {signedIn?.name ? `${signedIn.name.split(' ')[0]}, the` : 'The'} keep the password you were given, or choose your own.
              </div>
            </div>
            <div role="radiogroup" aria-label="Your password from now on" style={{ display: 'grid', gap: 10, gridTemplateColumns: '1fr 1fr' }}>
              {([['own', 'Choose my own', ''], ['keep', 'Keep the one I was given', '']] as const).map(([id, label, hint]) => (
                <button key={id} type="button" role="radio" aria-checked={pwWay === id} data-testid={`pw-way-${id}`}
                  onClick={() => { setPwWay(id); setErr(''); }}
                  style={{ textAlign: 'left', minHeight: 64, borderRadius: 10, padding: '10px 12px', cursor: 'pointer',
                    border: `1.5px solid ${pwWay === id ? 'var(--pf-brand)' : 'var(--pf-border)'}`,
                    background: pwWay === id ? 'var(--pf-blue-bg)' : 'var(--pf-surface)', color: 'var(--pf-ink)' }}>
                  <div style={{ font: '600 14px/1.3 Inter', color: pwWay === id ? 'var(--pf-brand)' : 'inherit' }}>{label}</div>
                  {hint ? <div className="muted-text" style={{ marginTop: 3, fontSize: 12 }}>{hint}</div> : null}
                </button>
              ))}
            </div>
            {pwWay === 'own' ? (
              <OwnPasswordForm
                current={pw || undefined}
                given
                loginCode={loginCode.trim() || signedIn?.loginCode}
                submitLabel="Save and continue"
                onDone={passwordChosen}
                intro={null}
              />
            ) : (
              <div className="stack" style={{ gap: 14 }} data-testid="keep-password">
                <div className="muted-text" style={{ lineHeight: 1.55 }}>
                  You can change it any time under Account.
                </div>
                {!pw && (
                  <div className="field">
                    <label className="kicker" htmlFor="pw-keep">The password you were given</label>
                    <input id="pw-keep" className="input" style={{ minHeight: 52 }} type="password" autoComplete="current-password"
                      value={keepPw} onChange={(e) => { setKeepPw(e.target.value); setErr(''); }} />
                  </div>
                )}
                {err && (
                  <div role="alert" style={{ border: '1px solid var(--pf-red-line)', background: 'var(--pf-red-bg)', borderRadius: 8, padding: '12px 14px', font: '500 13px/1.45 Inter', color: 'var(--pf-red-ink)' }}>
                    {err}
                  </div>
                )}
                <button className="btn btn-primary" disabled={busy || (!pw && !keepPw)} onClick={keepIt} data-testid="pw-keep">
                  {busy ? 'Saving…' : 'Keep it and continue'}
                </button>
              </div>
            )}
            <button className="btn btn-ghost" onClick={startAgain}>
              Not you? Back to sign in
            </button>
          </div>
        ) : (
          <div className="stack" style={{ gap: 22 }}>
            <div>
              <div className="kicker">{stepOf(choosing ? 3 : 2)}</div>
              <div style={{ font: '600 22px/1.25 Inter', color: 'var(--pf-brand)', marginTop: 6 }}>Verify your vehicle</div>
            </div>
            {/* 25 October (the owner): tap Truck or Bakkie. The typed plate stays only for a copy with no vehicles listed. */}
            {vehicles && vehicles.length > 0 ? (
              <div role="group" aria-label="Which vehicle" data-testid="vehicle-choices" style={{ display: 'grid', gap: 10 }}>
                {vehicles.map((v) => (
                  <button key={v.registration} type="button" disabled={busy} data-testid={`vehicle-${v.registration.replace(/\s+/g, '')}`}
                    onClick={() => doVerify(v.registration)}
                    style={{ textAlign: 'left', minHeight: 72, borderRadius: 12, padding: '12px 16px', cursor: 'pointer',
                      border: '1.5px solid var(--pf-border)', background: 'var(--pf-surface)', color: 'var(--pf-ink)' }}>
                    <div style={{ font: '600 18px/1.3 Inter', color: 'var(--pf-brand)' }}>{v.description || v.registration}</div>
                    <div style={{ font: '600 14px Inter', letterSpacing: '.08em', color: 'var(--pf-muted)', marginTop: 3 }}>{v.registration}</div>
                  </button>
                ))}
              </div>
            ) : vehicles && vehicles.length === 0 ? (
              <div className="field">
                <div className="kicker">Vehicle registration</div>
                <input
                  className="input"
                  style={{ minHeight: 56, font: '600 20px Inter', letterSpacing: '.06em' }}
                  placeholder="Enter vehicle registration"
                  value={reg}
                  onChange={(e) => {
                    setReg(e.target.value.toUpperCase());
                    setErr('');
                  }}
                />
              </div>
            ) : null}
            {err && (
              <div style={{ border: '1px solid var(--pf-red-line)', background: 'var(--pf-red-bg)', borderRadius: 8, padding: '12px 14px', font: '500 13px/1.45 Inter', color: 'var(--pf-red-ink)' }}>
                {err}
              </div>
            )}
            {vehicles && vehicles.length === 0 && (
              <button className="btn btn-primary" disabled={busy} onClick={() => doVerify()}>
                Verify and start shift
              </button>
            )}
            <button className="btn btn-secondary" onClick={() => setStep('signin')}>
              Back
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
