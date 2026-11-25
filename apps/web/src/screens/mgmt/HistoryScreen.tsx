import { useEffect, useMemo, useState } from 'react';
import { deliveryMonth, saToday, saWeekStart } from '@puriflow/shared';
import { useHeader } from '../../state/chromeStore';
import { getTeamHistory, type TeamHistory } from '../../api/endpoints';

/**
 * v113 (DRV-11): History — what the drivers delivered and collected, the
 * technicians' closed job cards, and everyone's sign-ins — for management.
 * Read from what the app already keeps (deliveries, job cards, sign-in
 * sessions and refused attempts): nothing is recorded twice.
 */
type Range = 'today' | 'week' | 'month' | 'pick';
const ROLE_WORDS: Record<string, string> = { driver: 'Driver', technician: 'Technician', coordinator: 'Warehouse', workshop: 'Workshop' };
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-ZA', {
  weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Johannesburg' }) : '—');
const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Johannesburg' }) : '—');

export function MgmtHistoryScreen() {
  useHeader('History', 'Work done and sign-ins');
  const [range, setRange] = useState<Range>('today');
  const [from, setFrom] = useState(saToday());
  const [to, setTo] = useState(saToday());
  const [person, setPerson] = useState('');
  const [tab, setTab] = useState<'work' | 'signins'>('work');
  const [data, setData] = useState<TeamHistory | null>(null);
  const [error, setError] = useState('');

  const span = useMemo(() => {
    const today = saToday();
    if (range === 'today') return { from: today, to: today };
    if (range === 'week') return { from: saWeekStart(), to: today };
    if (range === 'month') return { from: saToday(deliveryMonth().start), to: today };
    return { from, to };
  }, [range, from, to]);

  useEffect(() => {
    let alive = true;
    setError('');
    getTeamHistory(span.from, span.to, person || undefined)
      .then((r) => { if (alive) setData(r); })
      .catch((e) => { if (alive) setError(e instanceof Error ? e.message : 'Could not load the history.'); });
    return () => { alive = false; };
  }, [span.from, span.to, person]);

  const nameOf = (id: string) => data?.people.find((p) => p.id === id)?.name ?? 'Someone no longer on the team';
  const byPerson = useMemo(() => {
    const m = new Map<string, { deliveries: number; out: number; back: number; jobs: number; hours: number; signins: number; refused: number; first: string | null; last: string | null }>();
    const row = (id: string) => {
      if (!m.has(id)) m.set(id, { deliveries: 0, out: 0, back: 0, jobs: 0, hours: 0, signins: 0, refused: 0, first: null, last: null });
      return m.get(id)!;
    };
    for (const w of data?.work ?? []) {
      const r = row(w.personId);
      if (w.kind === 'delivery') { r.deliveries++; r.out += w.delivered; r.back += w.collected; }
      else { r.jobs++; r.hours += w.hours ?? 0; }
    }
    for (const s of data?.signins ?? []) {
      const r = row(s.personId);
      if (s.kind === 'refused') { r.refused++; continue; }
      if (s.kind === 'view-opened') continue;
      r.signins++;
      if (!r.first || s.at < r.first) r.first = s.at;
      if (!r.last || s.at > r.last) r.last = s.at;
    }
    return [...m.entries()].sort((a, b) => nameOf(a[0]).localeCompare(nameOf(b[0])));
  }, [data]);

  return (
    <div className="screen screen--wide" data-testid="mgmt-history">
      <div className="card stack--sm">
        <div className="seg seg--full" role="group" aria-label="Which days">
          {([['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['pick', 'Choose days']] as [Range, string][]).map(([id, label]) => (
            <button key={id} className={`seg-btn ${range === id ? 'active' : ''}`} aria-pressed={range === id} data-testid={`history-${id}`}
              onClick={() => setRange(id)}>{label}</button>
          ))}
        </div>
        {range === 'pick' && (
          <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
            <label className="field" style={{ flex: '1 1 140px' }}><span className="kicker">From</span>
              <input className="input" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></label>
            <label className="field" style={{ flex: '1 1 140px' }}><span className="kicker">To</span>
              <input className="input" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></label>
          </div>
        )}
        <label className="field"><span className="kicker">Who</span>
          <select className="input" value={person} onChange={(e) => setPerson(e.target.value)} data-testid="history-person">
            <option value="">Everyone</option>
            {(data?.people ?? []).map((p) => <option key={p.id} value={p.id}>{p.name} · {ROLE_WORDS[p.role] ?? p.role}</option>)}
          </select>
        </label>
      </div>

      {error && <div className="card muted-text" role="alert">{error}</div>}

      {/* Each person's day (or week, or month) in one line. */}
      <div className="grid-fill" data-testid="history-people">
        {byPerson.map(([id, r]) => (
          <div key={id} className="card" style={{ padding: 14 }}>
            <div style={{ font: '600 15px Inter', color: 'var(--pf-ink)' }}>{nameOf(id)}</div>
            <div className="muted-text" style={{ marginTop: 4 }}>
              {[r.deliveries ? `${r.deliveries} deliver${r.deliveries === 1 ? 'y' : 'ies'} · ${r.out} out, ${r.back} back` : null,
                r.jobs ? `${r.jobs} job card${r.jobs === 1 ? '' : 's'}${r.hours ? ` · ${r.hours.toFixed(1)} h on site` : ''}` : null,
                r.signins ? `signed in ${r.signins}× (${range === 'today' ? `first ${time(r.first)}` : `last ${when(r.last)}`})` : 'no sign-in',
                r.refused ? `${r.refused} refused attempt${r.refused === 1 ? '' : 's'}` : null].filter(Boolean).join(' · ')}
            </div>
          </div>
        ))}
        {data && byPerson.length === 0 && <div className="card muted-text">Nothing in these days.</div>}
      </div>

      <div className="seg" role="tablist" aria-label="Show">
        <button role="tab" aria-selected={tab === 'work'} className={`seg-btn ${tab === 'work' ? 'active' : ''}`} onClick={() => setTab('work')} data-testid="history-tab-work">
          Work done ({data?.work.length ?? 0})</button>
        <button role="tab" aria-selected={tab === 'signins'} className={`seg-btn ${tab === 'signins' ? 'active' : ''}`} onClick={() => setTab('signins')} data-testid="history-tab-signins">
          Sign-ins ({data?.signins.length ?? 0})</button>
      </div>

      {tab === 'work' && (
        <div className="card" style={{ padding: 0 }} data-testid="history-work">
          {(data?.work ?? []).map((w, i) => (
            <div key={`${w.reference}-${i}`} style={{ padding: '11px 14px', borderTop: i ? '1px solid var(--pf-hairline)' : 0, display: 'grid', gap: 3 }}>
              <div className="row row--between" style={{ flexWrap: 'wrap', gap: 6 }}>
                <span style={{ font: '600 13.5px Inter', color: 'var(--pf-ink)' }}>{w.customer} <span className="muted-text">· {w.area}</span></span>
                <span className="muted-text">{when(w.at)}</span>
              </div>
              <div className="muted-text">
                {nameOf(w.personId)} · {w.typeLabel} · {w.reference}
                {w.kind === 'delivery'
                  ? ` · ${w.delivered} out, ${w.collected} back${w.vehicle ? ` · ${w.vehicle}` : ''}`
                  : ` · job card ${w.jobCardNo} · on site ${time(w.checkIn)}–${time(w.checkOut)}${w.hours ? ` (${w.hours.toFixed(1)} h)` : ''}`}
              </div>
            </div>
          ))}
          {data && data.work.length === 0 && <div className="muted-text" style={{ padding: 14 }}>No deliveries or job cards completed in these days.</div>}
        </div>
      )}
      {tab === 'signins' && (
        <div className="card" style={{ padding: 0 }} data-testid="history-signins">
          {(data?.signins ?? []).map((s, i) => (
            <div key={`${s.at}-${i}`} className="row row--between" style={{ padding: '10px 14px', borderTop: i ? '1px solid var(--pf-hairline)' : 0, flexWrap: 'wrap' }}>
              <span style={{ font: '500 13.5px Inter', color: s.kind === 'refused' ? 'var(--pf-red-ink)' : 'var(--pf-ink)' }}>
                {nameOf(s.personId)} · {s.kind === 'refused' ? 'sign-in refused (wrong password, or outside hours)'
                  : s.kind === 'view-opened' ? `view opened by ${s.byName ?? 'Management'}` : 'signed in'}</span>
              <span className="muted-text">{when(s.at)}</span>
            </div>
          ))}
          {data && data.signins.length === 0 && <div className="muted-text" style={{ padding: 14 }}>No sign-ins in these days.</div>}
        </div>
      )}
    </div>
  );
}
