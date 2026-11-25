import { useEffect, useState } from 'react';
import { useHeader } from '../state/chromeStore';
import { useAuthStore } from '../state/authStore';
import { countText, fuelChecks, randText, readNum } from '@puriflow/shared';
import { getFuel, sendFuelEntry, type FuelBook, type FuelEntry } from '../api/endpoints';

/**
 * v114: FUEL CONSUMPTION — the owner, 8 October: "drivers record fuel on
 * the Driver App … each slip or inputted amount will come back to the ops
 * expense side".
 *
 * Each fill-up: the van, the date, the litres, the rands, the odometer and
 * a photo of the slip. It goes to the office's Expenses as Fuel for the
 * branch, where the cost per kilometre of each van is worked out from the
 * odometer readings. Typed but not sent (no signal), it is kept on the
 * phone and sent with the same id when it can be — the office files it
 * once, however many times it arrives.
 */
const OUTBOX = 'pf-fuel-outbox';
type Draft = { id: string; branch: string; vehicle: string; filledOn: string; litres: string; amount: string; odometer: string; station: string; slip: string | null };
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Johannesburg' });
const uuid = () => (crypto.randomUUID ? crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16); }));
const readOutbox = (): Draft[] => { try { return JSON.parse(localStorage.getItem(OUTBOX) || '[]'); } catch { return []; } };
const writeOutbox = (x: Draft[]) => { try { localStorage.setItem(OUTBOX, JSON.stringify(x)); } catch { /* full or private */ } };
/* Ops v219.2: one reader for what is typed, "1,234.50" and "1234,50" alike (shared readNum). */
const num = (s: string) => readNum(s);
const rand = (n: number) => randText(n);

/* The slip, made small enough to send on a weak signal (long side 1280 px). */
async function shrinkSlip(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('That photo could not be opened.')); i.src = url; });
    const scale = Math.min(1, 1280 / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * scale)); c.height = Math.max(1, Math.round(img.naturalHeight * scale));
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.7);
  } finally { URL.revokeObjectURL(url); }
}

export function FuelScreen() {
  const driver = useAuthStore((s) => s.driver);
  useHeader('Fuel consumption', driver?.name ?? '', false);
  const [book, setBook] = useState<FuelBook | null>(null);
  const [problem, setProblem] = useState('');
  const [said, setSaid] = useState('');
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState<Draft[]>(readOutbox());
  const blank = (b: FuelBook | null): Draft => ({ id: uuid(), branch: b?.branch ?? '', vehicle: b?.vehicle ?? '', filledOn: today(),
    litres: '', amount: '', odometer: '', station: '', slip: null });
  const [f, setF] = useState<Draft>(blank(null));
  const set = (k: keyof Draft, v: string | null) => { setF((p) => ({ ...p, [k]: v })); setProblem(''); setSaid(''); };

  const load = async () => {
    try {
      const b = await getFuel();
      setBook(b);
      setF((p) => ({ ...p, branch: p.branch || b.branch || '', vehicle: p.vehicle || b.vehicle || '' }));
    } catch { /* offline: the form still works and the outbox keeps it */ }
  };
  /* What waited for a signal goes first. */
  const flush = async () => {
    const out = readOutbox();
    if (!out.length) return;
    const left: Draft[] = [];
    for (const d of out) {
      try { await sendFuelEntry({ ...d, litres: num(d.litres), amount: num(d.amount), odometer: Math.round(num(d.odometer)), station: d.station || undefined }); }
      catch (e) { if (!(e instanceof Error) || !('status' in e) || Number((e as { status: number }).status) >= 500) left.push(d); }
    }
    writeOutbox(left); setWaiting(left);
  };
  useEffect(() => {
    void flush().then(load);
    const on = () => { void flush().then(load); };
    window.addEventListener('online', on);
    return () => window.removeEventListener('online', on);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const van = book?.vehicles.find((v) => v.registration === f.vehicle.toUpperCase().trim()) ?? null;
  const litres = num(f.litres), amount = num(f.amount), odo = num(f.odometer);
  const perLitre = litres > 0 && amount > 0 ? amount / litres : null;
  const gap = !f.vehicle.trim() ? 'Which van?' : !f.branch ? 'Which branch does the van work from?' : !(litres > 0) ? 'How many litres?'
    : !(amount > 0) ? 'How much was paid?' : !(odo >= 0) || f.odometer.trim() === '' ? 'What does the odometer read?'
    : f.filledOn > today() ? 'The date is today or before.'
    : perLitre !== null && (perLitre < 10 || perLitre > 60) ? `That is ${rand(perLitre)} a litre: check the litres and the amount.`
    : van?.lastOdometer !== null && van?.lastOdometer !== undefined && odo < van.lastOdometer ? `${van.registration} read ${countText(van.lastOdometer)} km last time: check the odometer.`
    : '';
  /* v115: what the office would query about this slip, said before it is saved
     (the same rules: a jump of 2,000 km or more, or a cost a km far off the van's
     usual). A lower odometer is already refused above. The driver may still save. */
  const doubts = gap || !van ? [] : fuelChecks({ spentOn: f.filledOn, createdAt: new Date().toISOString(), odometer: Math.round(odo), amount },
    [...(van.fills ?? []), ...(van.lastOdometer !== null && van.lastOdometer !== undefined && !(van.fills ?? []).length
      ? [{ spentOn: van.lastOn ?? f.filledOn, createdAt: '', odometer: van.lastOdometer, amount: 0 }] : [])],
    /* Ops release 3: the office's own distance (Ops → Fleet); the standard 2,000 km when it is not given. */
    book?.kmJump).filter((k) => k.code !== 'odometer_back');
  /* v136: the fill-up just saved, in figures. */
  const [figures, setFigures] = useState<FuelEntry['figures'] | null>(null);
  const save = async () => {
    if (gap || busy) return;
    setBusy(true); setProblem(''); setSaid(''); setFigures(null);
    const d = { ...f, vehicle: f.vehicle.toUpperCase().trim() };
    try {
      const r = await sendFuelEntry({ ...d, litres, amount, odometer: Math.round(odo), station: d.station || undefined });
      setSaid(r.entry.sentAt ? `Sent to the office${r.entry.opsRef ? ` as ${r.entry.opsRef}` : ''}.` : 'Saved. It goes to the office as soon as the office answers.');
      setFigures(r.entry.figures ?? null);
      setF({ ...blank(book), branch: d.branch, vehicle: d.vehicle });
      void load();
    } catch (e) {
      const status = (e as { status?: number }).status ?? 0;
      if (status && status < 500) setProblem(e instanceof Error ? e.message : 'That was not accepted.');
      else {
        const out = [...readOutbox().filter((x) => x.id !== d.id), d];
        writeOutbox(out); setWaiting(out);
        setSaid('No signal: it is kept on this phone and goes by itself when there is.');
        setF({ ...blank(book), branch: d.branch, vehicle: d.vehicle });
      }
    } finally { setBusy(false); }
  };

  return (
    <div className="screen stack" data-testid="fuel-screen">
      <div className="card stack--sm">
        <div className="kicker">Record a fill-up</div>
        <div className="field">
          <label className="kicker" htmlFor="fuel-van">Van (registration)</label>
          <input id="fuel-van" className="input" list="fuel-vans" value={f.vehicle} autoCapitalize="characters" data-testid="fuel-van"
            onChange={(e) => set('vehicle', e.target.value)} placeholder="CA 123-456" />
          <datalist id="fuel-vans">{book?.vehicles.map((v) => <option key={v.registration} value={v.registration}>{v.description}</option>)}</datalist>
          {van?.lastOdometer !== null && van?.lastOdometer !== undefined && <div className="muted-text">Last reading {countText(van.lastOdometer)} km{van.lastOn ? ` on ${van.lastOn}` : ''}</div>}
        </div>
        {(!book?.branch || (book?.branches.length ?? 0) > 1) && (
          <div className="field">
            <label className="kicker" htmlFor="fuel-branch">Branch</label>
            <select id="fuel-branch" className="input" value={f.branch} onChange={(e) => set('branch', e.target.value)} data-testid="fuel-branch">
              <option value="">Choose…</option>
              {(book?.branches ?? ['Dainfern', 'Ferndale']).map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          </div>
        )}
        <div className="field">
          <label className="kicker" htmlFor="fuel-date">Date</label>
          <input id="fuel-date" className="input" type="date" max={today()} value={f.filledOn} onChange={(e) => set('filledOn', e.target.value)} />
        </div>
        <div className="row" style={{ gap: 10 }}>
          <div className="field" style={{ flex: 1 }}>
            <label className="kicker" htmlFor="fuel-litres">Litres</label>
            <input id="fuel-litres" className="input input--lg" inputMode="decimal" value={f.litres} onChange={(e) => set('litres', e.target.value)} data-testid="fuel-litres" placeholder="0.00" />
          </div>
          <div className="field" style={{ flex: 1 }}>
            <label className="kicker" htmlFor="fuel-amount">Amount (R)</label>
            <input id="fuel-amount" className="input input--lg" inputMode="decimal" value={f.amount} onChange={(e) => set('amount', e.target.value)} data-testid="fuel-amount" placeholder="0.00" />
          </div>
        </div>
        {perLitre !== null && <div className="muted-text" data-testid="fuel-per-litre">{rand(perLitre)} a litre</div>}
        <div className="field">
          <label className="kicker" htmlFor="fuel-odo">Odometer (km)</label>
          <input id="fuel-odo" className="input input--lg" inputMode="numeric" value={f.odometer} onChange={(e) => set('odometer', e.target.value.replace(/[^\d]/g, ''))} data-testid="fuel-odometer" />
        </div>
        <div className="field">
          <label className="kicker" htmlFor="fuel-station">Garage (optional)</label>
          <input id="fuel-station" className="input" value={f.station} onChange={(e) => set('station', e.target.value)} placeholder="Engen Fourways" />
        </div>
        <div className="field">
          <span className="kicker">Slip</span>
          <label className="btn btn-ghost" style={{ justifyContent: 'center' }}>
            {f.slip ? 'Slip photo taken · take it again' : 'Take a photo of the slip'}
            <input type="file" accept="image/*" capture="environment" data-testid="fuel-slip" style={{ display: 'none' }}
              onChange={async (e) => { const file = e.target.files?.[0]; if (!file) return; try { set('slip', await shrinkSlip(file)); } catch (err) { setProblem(err instanceof Error ? err.message : 'That photo could not be used.'); } }} />
          </label>
          {f.slip && <img src={f.slip} alt="The slip" style={{ maxHeight: 160, objectFit: 'contain', borderRadius: 8, border: '1px solid var(--pf-hairline)' }} />}
        </div>
        {doubts.length > 0 && !problem && (
          <div role="alert" data-testid="fuel-check" style={{ background: 'var(--pf-amber-bg)', border: '1px solid var(--pf-amber-line)',
            color: 'var(--pf-amber-ink)', borderRadius: 8, padding: '10px 12px', display: 'grid', gap: 4, fontSize: 14 }}>
            {doubts.map((k) => <div key={k.code}>{k.text}</div>)}
            <div>Check the slip. If it is right, save it: the office sees this note beside it.</div>
          </div>
        )}
        {(problem || (gap && (f.litres || f.amount || f.odometer))) && <div role="alert" className="muted-text" style={{ color: 'var(--pf-danger, #b42318)' }} data-testid="fuel-problem">{problem || gap}</div>}
        {said && <div role="status" className="muted-text" data-testid="fuel-said">{said}</div>}
        {figures && <FillFigures f={figures} big />}
        <button className="btn btn-primary" disabled={!!gap || busy} onClick={() => void save()} data-testid="fuel-save">{busy ? 'Sending…' : doubts.length ? 'Save anyway' : 'Save the fill-up'}</button>
      </div>

      {waiting.length > 0 && (
        <div className="card stack--sm" data-testid="fuel-waiting">
          <div className="kicker">Waiting for a signal · {waiting.length}</div>
          {waiting.map((d) => <div key={d.id} className="muted-text">{d.filledOn} · {d.vehicle} · {d.litres} L · {rand(num(d.amount))}</div>)}
        </div>
      )}

      <div className="card stack--sm" data-testid="fuel-list">
        <div className="kicker">My fill-ups</div>
        {!book ? <div className="muted-text">Reading…</div> : book.entries.length === 0 ? <div className="muted-text">None recorded yet.</div>
          : book.entries.map((e) => (
            <div key={e.id} className="row row--between" style={{ borderTop: '1px solid var(--pf-hairline)', paddingTop: 8 }} data-fuel={e.id}>
              <div>
                <div style={{ font: '600 14px Inter', color: 'var(--pf-ink)' }}>{e.vehicle} · {e.litres} L · {rand(e.amount)}</div>
                <div className="muted-text">{e.filledOn} · {countText(e.odometer)} km{e.station ? ` · ${e.station}` : ''}</div>
                {e.figures && <FillFigures f={e.figures} />}
              </div>
              <div className="muted-text" style={{ textAlign: 'right' }}>{e.sentAt ? `At the office${e.opsRef ? ` · ${e.opsRef}` : ''}` : 'Sending…'}</div>
            </div>
          ))}
      </div>
    </div>
  );
}

/* v136: R a litre; and since the van's last fill, the km, km a litre and R a km (none when that stretch is in doubt). */
function FillFigures({ f, big = false }: { f: NonNullable<FuelEntry['figures']>; big?: boolean }) {
  const parts = [`${randText(f.perLitre)} a litre`,
    ...(f.km !== null ? [`${countText(f.km)} km since the last fill`] : []),
    ...(f.kmPerLitre !== null ? [`${f.kmPerLitre.toFixed(1)} km a litre`] : []),
    ...(f.randPerKm !== null ? [`${randText(f.randPerKm)} a km`] : [])];
  return big
    ? <div className="card" data-testid="fuel-figures" style={{ display: 'grid', gap: 4, padding: '10px 12px', background: 'var(--pf-inset)' }}>
        {parts.map((p) => <div key={p} style={{ font: '600 15px/1.4 Inter', color: 'var(--pf-ink)' }}>{p}</div>)}</div>
    : <div className="muted-text" data-testid="fuel-row-figures">{parts.join(' · ')}</div>;
}
