import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useHeader } from '../state/chromeStore';
import { getSurveys, openSurvey, type SurveyCallOut, type SurveyPurpose, type SurveySummary } from '../api/endpoints';
import { useLiveData } from '../hooks/useLiveData';
import { OfflineNote } from '../components/OfflineNote';
import { useSurveys, waitingWords } from '../state/surveyStore';
import { isNoConnection } from '../state/offlineCopy';
import { ApiError } from '../api/client';

/**
 * Ops release 12 (v216.8): the technician's site evaluations — the call-outs they were sent, to start a notebook
 * from, and the notebooks they have (with the office's word on each). No prices here.
 */
export const PURPOSES: [SurveyPurpose, string][] = [['new_installation', 'New installation'], ['existing_system', 'Existing system'], ['resurvey', 'Re-survey']];
const CHIP: Record<string, string> = { requested: 'chip--pending', in_progress: 'chip--inprogress', submitted: 'chip--service', revise: 'chip--notdelivered', approved: 'chip--completed', blocked: 'chip--notdelivered' };
const day = (d: string | null) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('en-ZA', { weekday: 'short', day: 'numeric', month: 'short' }) : '');

export function SurveysScreen() {
  const navigate = useNavigate();
  useHeader('Site evaluations', 'Call-outs and site visits', false);
  const list = useLiveData<{ surveys: SurveySummary[]; callOuts: SurveyCallOut[] }>('tech-surveys', getSurveys, 60_000);
  const { box, load, syncing, flush } = useSurveys();
  const [choosing, setChoosing] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const [problem, setProblem] = useState('');
  useEffect(() => { void load(); }, [load]);

  const surveys = list.data?.surveys ?? [];
  const callOuts = list.data?.callOuts ?? [];
  const open = surveys.filter((s) => !['approved', 'blocked'].includes(s.status));
  const closed = surveys.filter((s) => ['approved', 'blocked'].includes(s.status));
  const waiting = surveys.map((s) => ({ s, w: waitingWords(box, s.id) })).filter((x) => x.w.count > 0);

  async function start(c: SurveyCallOut, purpose: SurveyPurpose) {
    setProblem('');
    setOpening(true);
    try {
      const r = await openSurvey({ orderId: c.orderId, purpose });
      navigate(`/technician/surveys/${r.id}`);
    } catch (err) {
      setProblem(isNoConnection(err) ? 'Starting a notebook needs signal once. Try again when you have signal.' : err instanceof ApiError ? err.message : 'That did not work. Try again.');
    } finally {
      setOpening(false);
    }
  }

  return (
    <div className="screen" data-testid="surveys">
      <OfflineNote asOf={list.asOf} what="the site evaluations" />
      {list.error && !list.data && <div className="card muted-text" role="status">{list.error}</div>}
      {waiting.length > 0 && (
        <div className="card stack--sm" role="status" data-testid="sv-waiting" style={{ borderLeft: '3px solid var(--pf-amber-line)' }}>
          <div className="kicker">Waiting to send</div>
          {waiting.map(({ s, w }) => (
            <div key={s.id} style={{ font: '500 14px/1.45 Inter', color: 'var(--pf-ink)' }}>
              {s.customer.name} · {s.ref}: {w.refused ? `the office did not take it: ${w.refused}` : 'on this phone; it goes by itself when there is signal.'}
            </div>
          ))}
          <button className="btn btn-outline-action" disabled={syncing} onClick={() => void flush()}>{syncing ? 'Sending…' : 'Try now'}</button>
        </div>
      )}
      {problem && <div className="card" role="alert" style={{ color: 'var(--pf-danger, #b42318)' }}>{problem}</div>}

      {callOuts.length > 0 && <div className="kicker">Call-outs</div>}
      {callOuts.map((c) => (
        <div key={c.orderId} className="card stack--sm" data-testid="sv-callout" data-ref={c.ref}>
          <button style={{ all: 'unset', cursor: 'pointer' }} onClick={() => setChoosing(choosing === c.orderId ? null : c.orderId)} data-testid="sv-callout-open">
            <div className="row row--between" style={{ gap: 8, alignItems: 'baseline' }}>
              <span style={{ font: '600 15px/1.35 Inter', color: 'var(--pf-ink)' }}>{c.customer.name}</span>
              {c.due && <span className="chip">{day(c.due)}</span>}
            </div>
            <div className="muted-text" style={{ fontSize: 12.5 }}>{[c.ref, c.customer.area, c.customer.address].filter(Boolean).join(' · ')}</div>
            {c.notes && <div style={{ font: '500 13.5px/1.45 Inter', color: 'var(--pf-ink)', marginTop: 4 }}>{c.notes}</div>}
          </button>
          {choosing === c.orderId && (
            <div className="stack--sm" data-testid="sv-purpose">
              <div className="kicker">What is the visit for?</div>
              <div className="seg seg--full" role="group" aria-label="What the visit is for">
                {PURPOSES.map(([p, w]) => (
                  <button key={p} className="seg-btn" disabled={opening} data-purpose={p} onClick={() => void start(c, p)}>{w}</button>
                ))}
              </div>
            </div>
          )}
        </div>
      ))}

      {list.data && !open.length && !callOuts.length && <div className="card muted-text" data-testid="sv-none">No site evaluations.</div>}
      {open.length > 0 && <div className="kicker">Notebooks</div>}
      {[...open, ...closed].map((s) => (
        <button key={s.id} className="card stack--sm" data-testid="sv-item" data-ref={s.ref} onClick={() => navigate(`/technician/surveys/${s.id}`)}
          style={{ textAlign: 'left', width: '100%', cursor: 'pointer', opacity: ['approved', 'blocked'].includes(s.status) ? 0.75 : 1 }}>
          <div className="row row--between" style={{ gap: 8, alignItems: 'baseline' }}>
            <span style={{ font: '600 15px/1.35 Inter', color: 'var(--pf-ink)' }}>{s.customer.name}</span>
            <span className={`chip ${CHIP[s.status] ?? ''}`} data-testid="sv-status">{s.statusWords}</span>
          </div>
          <div className="muted-text" style={{ fontSize: 12.5 }}>
            {[s.ref, s.purposeWords, s.visitOn ? day(s.visitOn) : '', s.customer.area, s.lines ? `${s.lines} line${s.lines === 1 ? '' : 's'}` : '', s.photos ? `${s.photos} photo${s.photos === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ')}
          </div>
          {s.status === 'revise' && s.statusReason && (
            <div style={{ font: '500 13.5px/1.45 Inter', color: 'var(--pf-ink)' }} data-testid="sv-reason">The office: {s.statusReason}</div>
          )}
        </button>
      ))}
    </div>
  );
}
