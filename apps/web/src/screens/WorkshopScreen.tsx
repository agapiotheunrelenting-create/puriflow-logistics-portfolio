import { useMemo, useState } from 'react';
import { readNum } from '@puriflow/shared';
import { useHeader } from '../state/chromeStore';
import { finishRepair, getRepairParts, getRepairs, startRepair, type Repair, type RepairOutcome, type RepairPart } from '../api/endpoints';
import { useLiveData } from '../hooks/useLiveData';
import { OfflineNote } from '../components/OfflineNote';
import { PendingSyncCard } from '../components/PendingSyncCard';

/**
 * Ops v148: the Workshop's repairs (the owner, 21 October: "Add a new role election called workshop").
 *
 * A faulty dispenser a driver collected on a rental stop, with the customer's name and address. Start it, then Done:
 * the fault found, the work done, the parts (taken off stock where they came from), the hours and where it goes. The
 * repairs live in Puriflow Ops; the branch's office is told there.
 */
const OUTCOMES: { id: RepairOutcome; label: string }[] = [
  { id: 'to_stock', label: 'Back to stock' },
  { id: 'to_customer', label: 'Back to the customer' },
  { id: 'written_off', label: 'Written off' }
];
type Form = { id: string; faultFound: string; workDone: string; hours: string; outcome: RepairOutcome | ''; parts: { itemId: string; qty: string }[]; partsFrom: string };
/* Ops v219.2: one reader for what is typed (shared readNum). */
const num = (v: string) => readNum(v);
const day = (at: string | null) => (at ? new Date(at).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' }) : '');

function problemOf(f: Form): string | null {
  if (!f.faultFound.trim()) return 'Say what the fault was.';
  if (!f.outcome) return 'Choose where the dispenser goes.';
  if (f.outcome !== 'written_off' && !f.workDone.trim()) return 'Say what work was done.';
  const h = num(f.hours);
  if (!f.hours.trim() || !Number.isFinite(h) || h < 0 || h > 500) return 'Hours spent, like 1.5.';
  for (const p of f.parts) {
    if (!p.itemId) return 'Choose the part, or remove the line.';
    if (!(num(p.qty) > 0)) return 'A quantity above 0 for each part.';
  }
  if (new Set(f.parts.map((p) => p.itemId)).size !== f.parts.length) return 'One line for each part.';
  if (f.parts.length && !f.partsFrom) return 'Choose where the parts came from.';
  return null;
}

export function WorkshopScreen() {
  const [show, setShow] = useState<'open' | 'done'>('open');
  const list = useLiveData<{ repairs: Repair[] }>(`workshop-${show}`, () => getRepairs(show), 60_000);
  const parts = useLiveData<{ places: string[]; items: RepairPart[] }>('workshop-parts', getRepairParts, 60 * 60_000);
  useHeader('Repairs', 'Workshop', false);
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const places = parts.data?.places ?? [];
  const items = useMemo(() => parts.data?.items ?? [], [parts.data]);
  const repairs = list.data?.repairs ?? [];
  const problem = form ? problemOf(form) : null;
  const patch = (x: Partial<Form>) => setForm((f) => (f ? { ...f, ...x } : f));
  const setPart = (n: number, x: Partial<Form['parts'][number]>) =>
    setForm((f) => (f ? { ...f, parts: f.parts.map((p, i) => (i === n ? { ...p, ...x } : p)) } : f));

  const start = async (r: Repair) => {
    setBusy(true); setError('');
    try { await startRepair(r.id); await list.reload(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Not saved. Try again.'); }
    finally { setBusy(false); }
  };
  const save = async () => {
    if (!form || problem || busy) return;
    setBusy(true); setError('');
    try {
      const r = await finishRepair(form.id, {
        faultFound: form.faultFound.trim(), workDone: form.workDone.trim(), hours: num(form.hours), outcome: form.outcome as RepairOutcome,
        parts: form.parts.map((p) => ({ itemId: p.itemId, qty: num(p.qty) })),
        ...(form.parts.length ? { partsFrom: form.partsFrom } : {})
      });
      setForm(null);
      setDone(`${r.repair.ref}: done. The office is told.`);
      await list.reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Not saved. Try again.');
    } finally { setBusy(false); }
  };

  return (
    <div className="screen stack" data-testid="workshop-screen">
      <OfflineNote asOf={list.asOf} />
      {/* G1: work kept on this phone for a driver or technician (shown to whoever is signed in). */}
      <PendingSyncCard kind="driver" />
      <div className="choice-pair" role="tablist" aria-label="Repairs">
        {(['open', 'done'] as const).map((s) => (
          <button key={s} type="button" role="tab" aria-selected={show === s} data-testid={`ws-show-${s}`}
            className={show === s ? 'btn btn-primary' : 'btn-outline-action btn'} onClick={() => { setForm(null); setShow(s); }}>
            {s === 'open' ? 'To repair' : 'Done'}
          </button>
        ))}
      </div>
      {done && <div className="card" role="status" data-testid="ws-said">{done}</div>}
      {error && <div className="card" role="alert" style={{ color: 'var(--pf-red-ink)' }}>{error}</div>}
      {list.error && !list.data && <div className="card">{list.error}</div>}
      {list.loaded && !repairs.length && <div className="card" data-testid="ws-empty" style={{ font: '600 15px Inter' }}>{show === 'open' ? 'Nothing waiting' : 'Nothing done yet'}</div>}
      {repairs.map((r) => {
        const editing = form?.id === r.id;
        return (
          <div key={r.id} className="card stack" data-testid="ws-repair" data-ref={r.ref}>
            <div className="row row--between" style={{ alignItems: 'baseline', gap: 8 }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ font: '600 15px Inter', color: 'var(--pf-ink)' }}>{r.customer}</div>
                {r.address && <div className="muted-text">{r.address}</div>}
              </div>
              <span className="chip">{r.status === 'waiting' ? 'Waiting' : r.status === 'in_repair' ? 'In repair' : r.outcomeWords}</span>
            </div>
            <div style={{ font: '400 13px/1.5 Inter', color: 'var(--pf-ink-2)' }}>
              Fault: {r.faultReported || '—'}{r.swapped ? ' · a working unit was left' : ''}
            </div>
            <div className="muted-text">{r.ref} · {r.branch} · {r.bookedBy} · {day(r.bookedAt)}</div>
            {r.status === 'done' && (
              <div style={{ font: '400 13px/1.5 Inter', color: 'var(--pf-ink-2)', background: 'var(--pf-inset)', borderRadius: 8, padding: '8px 10px' }}>
                <div>Found: {r.faultFound}</div>
                {r.workDone && <div>Work: {r.workDone}</div>}
                <div>Parts: {r.parts.length ? r.parts.map((p) => `${p.name} × ${p.qty}`).join(', ') : 'none'}</div>
                <div className="muted-text">{r.hours} h · {r.doneBy} · {day(r.doneAt)}</div>
              </div>
            )}
            {r.status !== 'done' && !editing && (
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                {r.status === 'waiting' && <button type="button" className="btn-outline-action btn" disabled={busy} data-testid="ws-start" onClick={() => void start(r)}>Start</button>}
                <button type="button" className="btn btn-primary" disabled={busy} data-testid="ws-record"
                  onClick={() => { setDone(''); setError(''); setForm({ id: r.id, faultFound: r.faultReported && r.faultReported !== 'Faulty' ? r.faultReported : '',
                    workDone: '', hours: '', outcome: '', parts: [], partsFrom: places.includes(r.branch) ? r.branch : places[0] ?? '' }); }}>Done</button>
              </div>
            )}
            {editing && form && (
              <div className="stack" data-testid="ws-form" style={{ borderTop: '1px solid var(--pf-hairline)', paddingTop: 12 }}>
                <label className="field">
                  <span className="kicker">Fault found</span>
                  <input className="input" value={form.faultFound} maxLength={500} data-testid="ws-fault" onChange={(e) => patch({ faultFound: e.target.value })} />
                </label>
                <label className="field">
                  <span className="kicker">Work done</span>
                  <textarea className="input" rows={3} value={form.workDone} maxLength={1000} data-testid="ws-work" onChange={(e) => patch({ workDone: e.target.value })} />
                </label>
                <div className="stack">
                  <span className="kicker">Parts used</span>
                  {form.parts.map((p, n) => (
                    <div key={n} className="row" style={{ gap: 6 }} data-testid="ws-part">
                      <select className="input" style={{ flex: 1, minWidth: 0 }} aria-label="Part" value={p.itemId} onChange={(e) => setPart(n, { itemId: e.target.value })}>
                        <option value="">Choose a part</option>
                        {items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                      </select>
                      <input className="input" style={{ width: 72 }} inputMode="decimal" aria-label="Quantity" value={p.qty} onChange={(e) => setPart(n, { qty: e.target.value })} />
                      <button type="button" className="btn-outline-action btn" aria-label="Remove this part" onClick={() => patch({ parts: form.parts.filter((_, i) => i !== n) })}>×</button>
                    </div>
                  ))}
                  <button type="button" className="btn-outline-action btn" data-testid="ws-add-part" disabled={!items.length}
                    onClick={() => patch({ parts: [...form.parts, { itemId: '', qty: '1' }] })}>Add a part</button>
                  {form.parts.length > 0 && places.length > 1 && (
                    <label className="field">
                      <span className="kicker">Taken from</span>
                      <select className="input" value={form.partsFrom} data-testid="ws-from" onChange={(e) => patch({ partsFrom: e.target.value })}>
                        {places.map((pl) => <option key={pl} value={pl}>{pl}</option>)}
                      </select>
                    </label>
                  )}
                </div>
                <label className="field">
                  <span className="kicker">Hours</span>
                  <input className="input" inputMode="decimal" style={{ maxWidth: 120 }} value={form.hours} data-testid="ws-hours" onChange={(e) => patch({ hours: e.target.value })} />
                </label>
                <div className="stack">
                  <span className="kicker">Where it goes</span>
                  <div className="row" style={{ gap: 6, flexWrap: 'wrap' }} role="group" aria-label="Where it goes">
                    {OUTCOMES.map((o) => (
                      <button key={o.id} type="button" aria-pressed={form.outcome === o.id} data-testid={`ws-outcome-${o.id}`}
                        className={form.outcome === o.id ? 'btn btn-primary' : 'btn-outline-action btn'} onClick={() => patch({ outcome: o.id })}>{o.label}</button>
                    ))}
                  </div>
                </div>
                {problem && <div className="muted-text" data-testid="ws-problem">{problem}</div>}
                <div className="row" style={{ gap: 8 }}>
                  <button type="button" className="btn btn-primary" disabled={busy || !!problem} data-testid="ws-save" onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button>
                  <button type="button" className="btn-outline-action btn" disabled={busy} onClick={() => setForm(null)}>Cancel</button>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
