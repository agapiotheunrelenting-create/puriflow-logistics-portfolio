import { useEffect, useRef, useState } from 'react';
import { apiFetch, ApiError } from '../api/client';
import { deviceKey, keepDeviceKey } from '../state/deviceLock';

/*
 * Only registered devices (the owner, 4 and 14 November 2026): what a phone or computer the app has not registered sees
 * while the lock is on. The owner's doors photo behind one line; nothing names the app. Five taps on the line show the
 * code box (the owner's choice: hidden); a code from Management (Settings → Devices) or the emergency code opens this
 * device, which then signs in as usual.
 */
export function NoAccessScreen() {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const taps = useRef({ n: 0, at: 0 });
  /* A key that arrives after all (an answer to another call, or another tab typing a code): the app opens again. */
  useEffect(() => {
    const had = deviceKey();
    const t = window.setInterval(() => { if (deviceKey() && deviceKey() !== had) window.location.reload(); }, 1000);
    return () => window.clearInterval(t);
  }, []);

  const tap = () => {
    const now = Date.now();
    taps.current = { n: now - taps.current.at < 1500 ? taps.current.n + 1 : 1, at: now };
    if (taps.current.n >= 5) setOpen(true);
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const r = await apiFetch<{ ok: boolean; key?: string }>('/device/register', { method: 'POST', body: JSON.stringify({ code }) });
      if (r.key) keepDeviceKey(r.key);
      window.location.reload();
    } catch (err) {
      setError(err instanceof ApiError && err.status === 429 ? 'Too many tries. Wait 15 minutes.' : err instanceof Error ? err.message : "That code doesn't work.");
      setBusy(false);
    }
  };

  return (
    <div className="no-access" data-testid="no-access-screen">
      <style>{`
        .no-access{position:fixed;inset:0;display:grid;place-items:center;background:#dfe7ec url(/no-access.webp?v=1) center/cover no-repeat;color:#0d2137;z-index:1000}
        @media (max-aspect-ratio:3/4){.no-access{background-image:url(/no-access-phone.webp?v=1)}}
        .no-access main{margin:16px;padding:20px 26px;text-align:center;max-width:320px;background:rgba(255,255,255,.74);-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);border-radius:14px;box-shadow:0 10px 34px rgba(13,33,55,.16)}
        .no-access p{margin:0;font-weight:600;cursor:default;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent}
        .no-access form{display:grid;gap:10px;margin-top:18px}
        .no-access input{font:inherit;font-size:18px;letter-spacing:.12em;text-align:center;text-transform:uppercase;padding:10px 12px;border:1px solid #b9c4cd;border-radius:8px;background:#fff;color:#0d2137}
        .no-access button{font:inherit;font-weight:600;padding:10px 12px;border:0;border-radius:8px;background:#0f766e;color:#fff;cursor:pointer}
        .no-access button:disabled{opacity:.6}
        .no-access .err{min-height:1.5em;font-size:14px;color:#b42318}
        @media (prefers-color-scheme:dark){.no-access{background-color:#111417}.no-access::before{content:"";position:fixed;inset:0;background:rgba(6,12,20,.5)}
          .no-access main{position:relative;background:rgba(17,22,28,.74);color:#e6e9ec}.no-access input{background:#1b2025;color:#e6e9ec;border-color:#3a434c}.no-access .err{color:#ff8a80}}
      `}</style>
      <main>
        <p onClick={tap} data-testid="no-access">Sorry, you don't have access.</p>
        {open && (
          <form onSubmit={submit} autoComplete="off">
            <input aria-label="Code" autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false} maxLength={128} autoFocus
              value={code} onChange={(e) => setCode(e.target.value)} data-testid="device-code" />
            <button type="submit" disabled={busy} data-testid="device-open">Open</button>
            <div className="err" role="alert" data-testid="device-error">{error}</div>
          </form>
        )}
      </main>
    </div>
  );
}
