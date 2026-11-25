import { useCallback, useEffect, useState } from 'react';
import { ApiError, apiFetch } from '../../api/client';
import { useHeader } from '../../state/chromeStore';

/*
 * Settings → Devices (Management; the owner, 14 November 2026: "the office site and the drivers' phones"). The phones
 * and computers that may open the app. With the lock on, any other sees only "Sorry, you don't have access." until a
 * one-time code from here is typed on it (api: auth/deviceLock.ts, routes/devices.ts).
 */
type Device = { id: string; name: string; kind: string; via: string; last_seen_at: string; registered_by: string | null; used_by: string[] };
type Code = { id: string; name: string; expires_at: string; made_by: string };
type Devices = { on: boolean; forcedOff: boolean; rescue: boolean; thisDevice: string | null; devices: Device[]; codes: Code[]; missing: string[] };

const when = (iso: string) => {
  try {
    return new Date(iso).toLocaleString('en-ZA', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Johannesburg' });
  } catch { return iso; }
};
const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Johannesburg' });

export function DevicesScreen() {
  useHeader('Settings', 'Devices');
  const [data, setData] = useState<Devices | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const [made, setMade] = useState<{ code: string; name: string; expiresAt: string } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [askOn, setAskOn] = useState(false);

  const load = useCallback(async () => {
    try { setData(await apiFetch<Devices>('/devices')); setError(''); } catch (e) { setError(e instanceof Error ? e.message : 'That did not load.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError('');
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : 'That did not work.'); }
    setBusy(null);
  };
  const lock = (on: boolean, anyway = false) => run('lock', async () => {
    setAskOn(false);
    try {
      await apiFetch('/devices/lock', { method: 'PUT', body: JSON.stringify({ on, ...(anyway ? { anyway: true } : {}) }) });
    } catch (e) {
      /* Someone would be stopped: the server names them; turning on is asked once more. */
      if (e instanceof ApiError && e.code === 'people_missing') { await load(); setAskOn(true); return; }
      throw e;
    }
    await load();
  });
  const make = () => run('make', async () => {
    const r = await apiFetch<{ code: string; name: string; expiresAt: string }>('/devices/codes', { method: 'POST', body: JSON.stringify({ name: (naming ?? '').trim() }) });
    setMade(r); setNaming(null); setCopied(false); await load();
  });
  const cancel = (k: Code) => run(k.id, async () => { await apiFetch(`/devices/codes/${k.id}/cancel`, { method: 'POST', body: '{}' }); await load(); });
  const remove = (d: Device) => run(d.id, async () => {
    await apiFetch(`/devices/${d.id}/remove`, { method: 'POST', body: '{}' });
    setRemoving(null); await load();
  });
  const copy = async () => {
    try { await navigator.clipboard.writeText(made?.code ?? ''); setCopied(true); } catch { setCopied(false); }
  };

  if (!data) {
    return <div className="screen screen--wide stack">{error ? <p className="muted-text" role="alert">{error}</p> : <p className="muted-text">Loading…</p>}</div>;
  }
  const mayLock = !data.forcedOff && busy !== 'lock';
  const howIn = (d: Device) => d.via === 'code' ? `Code from ${d.registered_by ?? 'Management'}` : d.via === 'rescue' ? 'Emergency code' : '';
  return (
    <div className="screen screen--wide stack" data-testid="devices-settings">
      {error && <p className="muted-text" role="alert" style={{ color: 'var(--danger, #b42318)' }}>{error}</p>}

      <section className="card stack--sm">
        <div className="kicker">Only registered devices</div>
        <div className="row" role="radiogroup" aria-label="Only registered devices" style={{ gap: 8 }}>
          {([[false, 'Off'], [true, 'On']] as const).map(([v, l]) => (
            <button key={l} type="button" role="radio" aria-checked={data.on === v} disabled={!mayLock}
              className={data.on === v ? 'btn btn-primary' : 'btn btn-ghost'} data-testid={`devices-lock-${l.toLowerCase()}`}
              onClick={() => data.on !== v && lock(v)}>{l}</button>
          ))}
        </div>
        {data.forcedOff && <p className="muted-text" data-testid="devices-forced-off">Off in Render (DEVICE_GATE=off).</p>}
        {!data.rescue && <p className="muted-text" data-testid="devices-no-rescue">No emergency code in Render (DEVICE_RESCUE_CODE).</p>}
        {data.missing.length > 0 && (
          <p className="muted-text" data-testid="devices-missing"><b>No registered device yet:</b> {data.missing.join(', ')}</p>
        )}
        {askOn && !data.on && data.missing.length > 0 && (
          <div className="stack--sm" data-testid="devices-ask-on">
            <p><b>{data.missing.length === 1 ? 'This person' : `These ${data.missing.length} people`} will be stopped until they get a code.</b></p>
            <div className="row" style={{ gap: 8 }}>
              <button type="button" className="btn btn-danger-outline" disabled={busy === 'lock'} data-testid="devices-on-anyway" onClick={() => void lock(true, true)}>Turn on anyway</button>
              <button type="button" className="btn btn-ghost" onClick={() => setAskOn(false)}>Cancel</button>
            </div>
          </div>
        )}
      </section>

      <section className="card stack--sm">
        {naming === null && !made && (
          <div><button type="button" className="btn btn-outline-brand" data-testid="devices-add" onClick={() => { setNaming(''); setError(''); }}>Add a device</button></div>
        )}
        {naming !== null && (
          <div className="stack--sm" data-testid="devices-naming">
            <label className="field">
              <span>Who is it for?</span>
              <input className="input" value={naming} maxLength={80} autoFocus placeholder="Thabo's phone" data-testid="devices-name"
                onChange={(e) => setNaming(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && naming.trim()) { e.preventDefault(); void make(); } }} />
            </label>
            <div className="row" style={{ gap: 8 }}>
              <button type="button" className="btn btn-primary" disabled={!naming.trim() || busy === 'make'} data-testid="devices-make" onClick={() => void make()}>
                {busy === 'make' ? 'Making…' : 'Make code'}
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setNaming(null)}>Cancel</button>
            </div>
          </div>
        )}
        {made && (
          <div className="stack--sm" data-testid="devices-made">
            <div className="kicker">{made.name}</div>
            <div style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: 28, fontWeight: 700, letterSpacing: '0.08em' }}
              data-testid="devices-code">{made.code}</div>
            <p className="muted-text">Works once, until {when(made.expiresAt)}.</p>
            <div className="row" style={{ gap: 8 }}>
              <button type="button" className="btn btn-outline-brand" data-testid="devices-copy" onClick={() => void copy()}>{copied ? 'Copied' : 'Copy'}</button>
              <button type="button" className="btn btn-ghost" data-testid="devices-done" onClick={() => setMade(null)}>Done</button>
            </div>
          </div>
        )}
        {data.codes.length > 0 && (
          <div className="stack--sm" data-testid="devices-codes">
            <div className="kicker">Codes not used yet</div>
            {data.codes.map((k) => (
              <div key={k.id} className="row" style={{ justifyContent: 'space-between', gap: 8 }} data-testid="devices-code-row">
                <div><b>{k.name}</b><div className="muted-text">Until {when(k.expires_at)} · {k.made_by}</div></div>
                <button type="button" className="btn btn-ghost" disabled={busy === k.id} onClick={() => void cancel(k)}>Cancel</button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card stack--sm" data-testid="devices-list">
        <div className="kicker">Registered · {data.devices.length}</div>
        {data.devices.length === 0 && <p className="muted-text">No devices yet</p>}
        {data.devices.map((d) => (
          <div key={d.id} className="row" style={{ justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }} data-testid="devices-row">
            <div>
              <b>{d.name || d.kind || 'Device'}</b>
              {d.id === data.thisDevice && <span className="muted-text" data-testid="devices-this"> · This device</span>}
              <div className="muted-text">{[d.kind, d.used_by.slice(0, 3).join(', '), `Last used ${day(d.last_seen_at)}`, howIn(d)].filter(Boolean).join(' · ')}</div>
            </div>
            {d.id !== data.thisDevice && (removing === d.id ? (
              <div className="row" style={{ gap: 6 }}>
                <button type="button" className="btn btn-danger-outline" disabled={busy === d.id} data-testid="devices-remove-yes" onClick={() => void remove(d)}>
                  {busy === d.id ? 'Removing…' : 'Remove'}
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => setRemoving(null)}>Keep</button>
              </div>
            ) : (
              <button type="button" className="btn btn-ghost" data-testid="devices-remove" onClick={() => setRemoving(d.id)}>Remove</button>
            ))}
          </div>
        ))}
      </section>
    </div>
  );
}
