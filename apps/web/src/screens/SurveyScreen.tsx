import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useHeader } from '../state/chromeStore';
import {
  getSurvey, getSurveyCatalogue, type SurveyAction, type SurveyCatalogueItem, type SurveyDetail, type SurveyFacts, type SurveyLine,
  type SurveyNotebook, type SurveyReading
} from '../api/endpoints';
import { useLiveData } from '../hooks/useLiveData';
import { OfflineNote } from '../components/OfflineNote';
import { imageSize, shrinkPhoto } from '../state/photo';
import { SurveyMarkup, type MarkedPhoto } from './SurveyMarkup';
import { SurveyLayout, SurveyPartsPipes, emptyLayout, PIPE_SIZES, PIPE_TYPES as LAYOUT_PIPE_TYPES } from './SurveyLayout';
import { WORK_PICK, WORK_PICKS, layoutChecks, layoutSvg, layoutWorks, marksSvg, worksAgainst, type Layout } from '../siteVision/render';
import { NumberBox } from '../components/NumberBox';
import { PHOTO_LABELS, type PhotoLabel } from '@puriflow/shared';
import { MAX_PHOTOS, MAX_VIDEO_BYTES, useSurveys, videoKind, waitingWords } from '../state/surveyStore';

/**
 * Ops release 12 (v216.8): the site notebook (the owner, 10 November: "what needs to be installed, what … needs to be
 * replaced, what parts need to be replaced, the pipe size, the pipe type").
 *
 * Free notes first, then the site's facts (each reading measured or estimated, the last visit's beside it), the lines of
 * what is needed (a price-book item where there is one, else typed; never a price), photos and one short video. Kept on
 * the phone as it is typed and sent by itself; Send to the office makes a version the office reads.
 */
const ACTIONS: [SurveyAction, string][] = [['install', 'Install'], ['replace', 'Replace'], ['repair', 'Repair'], ['remove', 'Remove'], ['check', 'Check']];
const SOURCES: [NonNullable<SurveyFacts['waterSource']>, string][] = [['municipal', 'Municipal'], ['borehole', 'Borehole'], ['rainwater', 'Rainwater'], ['jojo', 'JoJo tank'], ['mixed', 'Mixed'], ['other', 'Other']];
const POWER: [NonNullable<SurveyFacts['power']>, string][] = [['at_hand', 'At hand'], ['extension', 'Extension needed'], ['none', 'None']];
const READINGS: [keyof SurveyFacts, string, string][] = [['pressure', 'Pressure', 'bar'], ['tdsIn', 'TDS in', 'ppm'], ['tdsOut', 'TDS out', 'ppm'], ['flow', 'Flow', 'L/min'], ['ph', 'pH', ''], ['hardness', 'Hardness', 'mg/L']];
/* One list of pipe types for the lines and the layout. */
const PIPE_TYPES = LAYOUT_PIPE_TYPES;
const uid = () => crypto.randomUUID().slice(0, 8);
const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

function hasContent(n: SurveyNotebook): boolean {
  const f = n.facts ?? {};
  const fact = Object.values(f).some((v) => (v && typeof v === 'object' ? (v as SurveyReading).value != null : !!v));
  return !!(n.notes?.trim() || n.customerWants?.trim() || fact || n.lines?.length || n.photos?.length || n.video || n.layout?.items?.length);
}

function Reading({ k, label, unit, r, last, set, disabled }: { k: string; label: string; unit: string; r: SurveyReading | undefined; last: SurveyReading | undefined; set: (r: SurveyReading) => void; disabled: boolean }) {
  return (
    <div className="field" data-reading={k}>
      <span className="kicker">{label}{unit ? ` (${unit})` : ''}</span>
      <NumberBox value={r?.value} label={label} disabled={disabled} testid={`sv-reading-${k}`}
        onChange={(v) => set({ value: v, how: v == null ? null : r?.how ?? 'measured' })} />
      {r?.value != null && (
        <div className="seg seg--full" role="group" aria-label={`${label}: how it was taken`}>
          {(['measured', 'estimated'] as const).map((h) => (
            <button key={h} className={`seg-btn ${r.how === h ? 'active' : ''}`} aria-pressed={r.how === h} disabled={disabled} data-how={h}
              onClick={() => set({ ...r, how: h })}>{h === 'measured' ? 'Measured' : 'Estimated'}</button>
          ))}
        </div>
      )}
      {last?.value != null && <span className="muted-text" style={{ fontSize: 12 }}>Last visit: {last.value}{unit ? ` ${unit}` : ''}{last.how === 'estimated' ? ' (estimated)' : ''}</span>}
    </div>
  );
}

function LineCard({ l, n, items, set, remove, disabled }: { l: SurveyLine; n: number; items: SurveyCatalogueItem[]; set: (l: SurveyLine) => void; remove: () => void; disabled: boolean }) {
  const [focus, setFocus] = useState(false);
  const hits = useMemo(() => {
    const q = words(l.name);
    if (!focus || l.productId || q.join('').length < 2) return [];
    return items.filter((it) => { const w = words(`${it.name} ${it.code ?? ''}`); return q.every((x) => w.some((y) => y.startsWith(x))); }).slice(0, 6);
  }, [l.name, l.productId, focus, items]);
  return (
    <div className="card stack--sm" data-testid="sv-line" data-line={n + 1}>
      <div className="row row--between" style={{ alignItems: 'center', gap: 8 }}>
        <span className="kicker">Line {n + 1}</span>
        {!disabled && <button className="btn btn-ghost" style={{ width: 'auto', padding: '2px 10px' }} onClick={remove} aria-label={`Remove line ${n + 1}`}>Remove</button>}
      </div>
      <div className="seg seg--full" role="group" aria-label={`Line ${n + 1}: what to do`}>
        {ACTIONS.map(([a, w]) => (
          <button key={a} className={`seg-btn ${l.action === a ? 'active' : ''}`} aria-pressed={l.action === a} disabled={disabled} data-action={a}
            onClick={() => set({ ...l, action: a })}>{w}</button>
        ))}
      </div>
      <label className="field" style={{ position: 'relative' }}>
        <span className="kicker">Item</span>
        <input className="input" value={l.name} disabled={disabled} data-testid="sv-line-name" placeholder="Search the price book or type it"
          onFocus={() => setFocus(true)} onBlur={() => setTimeout(() => setFocus(false), 200)}
          onChange={(e) => set({ ...l, name: e.target.value, ...(l.productId ? { productId: null, code: null } : {}) })} />
        {l.code && <span className="muted-text" style={{ fontSize: 12 }} data-testid="sv-line-code">{l.code}</span>}
        {hits.length > 0 && (
          <div className="card stack--sm" style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 5, padding: 6 }} data-testid="sv-line-hits">
            {hits.map((it) => (
              <button key={it.id} className="btn btn-ghost" style={{ justifyContent: 'flex-start', textAlign: 'left', minHeight: 40 }}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => { set({ ...l, productId: it.id, code: it.code, name: it.name, unit: l.unit || it.unit || undefined }); setFocus(false); }}>
                <span style={{ font: '500 13.5px/1.3 Inter' }}>{it.name}</span>
                {it.code && <span className="muted-text" style={{ fontSize: 11.5, marginLeft: 6 }}>{it.code}</span>}
              </button>
            ))}
          </div>
        )}
      </label>
      <div className="row" style={{ gap: 8 }}>
        <label className="field" style={{ flex: '1 1 0', minWidth: 0 }}>
          <span className="kicker">How many</span>
          <NumberBox value={l.qty} label={`Line ${n + 1}: how many`} disabled={disabled} onChange={(v) => set({ ...l, qty: v ?? undefined })} />
        </label>
        <label className="field" style={{ flex: '1 1 0', minWidth: 0 }}>
          <span className="kicker">Unit</span>
          <input className="input" value={l.unit ?? ''} disabled={disabled} onChange={(e) => set({ ...l, unit: e.target.value })} />
        </label>
      </div>
      <div className="row" style={{ gap: 8 }}>
        <label className="field" style={{ flex: '1 1 0', minWidth: 0 }}>
          <span className="kicker">Pipe size</span>
          <input className="input" list="sv-pipe-sizes" value={l.pipeSize ?? ''} disabled={disabled} data-testid="sv-line-pipe-size" onChange={(e) => set({ ...l, pipeSize: e.target.value })} />
        </label>
        <label className="field" style={{ flex: '1 1 0', minWidth: 0 }}>
          <span className="kicker">Pipe type</span>
          <input className="input" list="sv-pipe-types" value={l.pipeType ?? ''} disabled={disabled} data-testid="sv-line-pipe-type" onChange={(e) => set({ ...l, pipeType: e.target.value })} />
        </label>
      </div>
      <label className="field">
        <span className="kicker">Fittings</span>
        <input className="input" value={l.fittings ?? ''} disabled={disabled} onChange={(e) => set({ ...l, fittings: e.target.value })} />
      </label>
      <label className="field">
        <span className="kicker">Note</span>
        <input className="input" value={l.note ?? ''} disabled={disabled} onChange={(e) => set({ ...l, note: e.target.value })} />
      </label>
    </div>
  );
}

/** A photo's picture, from this phone or the office (the store keeps it). */
function usePhotoSrc(surveyId: string, photoId: string | null | undefined): string | null {
  const photoData = useSurveys((s) => s.photoData);
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (!photoId) { setSrc(null); return undefined; }
    let live = true; void photoData(surveyId, photoId).then((d) => { if (live) setSrc(d); }); return () => { live = false; };
  }, [surveyId, photoId, photoData]);
  return src;
}

function Thumb({ surveyId, photo }: { surveyId: string; photo: MarkedPhoto }) {
  const src = usePhotoSrc(surveyId, photo.id);
  return src ? (
    <div style={{ position: 'relative', width: '100%', aspectRatio: '4 / 3', borderRadius: 8, overflow: 'hidden', border: '1px solid var(--pf-hairline)' }}>
      <img src={src} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
      {(photo.marks?.length ?? 0) > 0 && <div aria-hidden="true" data-testid="sv-photo-marks" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
        dangerouslySetInnerHTML={{ __html: marksSvg(photo.marks!, { width: photo.w, height: photo.h, fit: 'cover' }) }} />}
    </div>
  ) : <div style={{ width: '100%', aspectRatio: '4 / 3', borderRadius: 8, background: 'var(--pf-neutral-bg, rgba(12,66,101,0.08))' }} />;
}

/** The photo being marked: its picture, then the editor. */
function MarkupFor({ surveyId, photo, readOnly, onChange, onClose }: { surveyId: string; photo: MarkedPhoto; readOnly: boolean; onChange: (p: MarkedPhoto) => void; onClose: () => void }) {
  const src = usePhotoSrc(surveyId, photo.id);
  return src ? <SurveyMarkup src={src} photo={photo} readOnly={readOnly} onChange={onChange} onClose={onClose} /> : null;
}

export function SurveyScreen() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const live = useLiveData<{ survey: SurveyDetail }>(`tech-survey:${id}`, () => getSurvey(id), 60_000);
  const cat = useLiveData<{ items: { id: string; name: string; code: string | null; category: string | null; unit: string | null }[] }>('survey-catalogue', getSurveyCatalogue, 30 * 60_000);
  const s = live.data?.survey ?? null;
  const store = useSurveys();
  const { box, loaded, load, adopt, edit } = store;
  const local = box.drafts[id];
  useHeader(s?.ref ?? 'Site evaluation', s?.customer.name ?? '', true);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (s && loaded) adopt(id, { draft: s.draft, draftRev: s.draftRev, editable: s.editable, statusWords: s.statusWords });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s?.draftRev, s?.status, s?.editable, loaded, id]);

  const [problem, setProblem] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [said, setSaid] = useState('');

  const nb: SurveyNotebook = local?.draft ?? s?.draft ?? {};
  const facts = nb.facts ?? {};
  const lines = nb.lines ?? [];
  const photos = nb.photos ?? [];
  const sendJob = box.sends.find((x) => x.surveyId === id);
  const videoJob = box.videos.find((v) => v.surveyId === id);
  const waiting = waitingWords(box, id);
  const closed = !!s && !s.editable;
  const readOnly = !loaded || closed || !!local?.closed || (!!sendJob && !sendJob.refused) || !!local?.conflict;
  const prev = s?.previous?.facts ?? {};

  const put = (patch: Partial<SurveyNotebook>) => { setSaid(''); edit(id, { ...nb, ...patch }); };
  /* SiteVision Phase 2: the photo being marked, and the layout (drawn, or as a list). */
  const [marking, setMarking] = useState<string | null>(null);
  const [drawing, setDrawing] = useState(false);
  const layout: Layout = nb.layout ?? emptyLayout();
  const bgSrc = usePhotoSrc(id, layout.background ?? null);
  const setLayout = (l: Layout) => put({ layout: l });
  /* Marks and the layout only where the office's server keeps them (its notebook schema 2): never drawn to be dropped. */
  const drawingsOn = (s?.schemaVersion ?? 0) >= 2;
  /* The layout drawn as the office draws it (words larger for the phone); the photo under its sheet only. */
  const hardness = nb.facts?.hardness?.value ?? null;
  const previewSvg = layout.items.length ? layoutSvg(layout, { sheet: !layout.background, text: 2.2, facts: { hardness } }) : '';
  /* What the drawing still needs and what practice asks of it: read again before it is sent (never a stop). */
  const layoutAsks = drawingsOn && layout.items.length ? layoutChecks(layout, { hardness }) : [];
  const previewShare = 700 / Number(/viewBox="0 0 \d+ (\d+)"/.exec(previewSvg)?.[1] ?? 700);
  const setFacts = (patch: Partial<SurveyFacts>) => put({ facts: { ...facts, ...patch } });
  const setLine = (i: number, l: SurveyLine) => put({ lines: lines.map((x, n) => (n === i ? l : x)) });
  /* The drawing's site works as lines of their own ("work-…"): added, brought up to date when the drawing changes (its
     count as well as its words), and taken away when the drawing no longer calls for them. A figure the technician
     changed on a line stays until the drawing changes that very figure; a typed line is never touched (worksAgainst). */
  const works = drawingsOn ? layoutWorks(layout) : [];
  /* (Only once the evaluation is read and its drawings are kept: before that the drawing is not known, and its lines
     must not read as no longer called for.) */
  const worksNow = drawingsOn ? worksAgainst(lines, works) : { missing: [], changed: [], gone: [], lines };
  const worksStale = worksNow.changed.length + worksNow.gone.length > 0;
  const worksToDo = worksStale || worksNow.missing.length > 0;
  const syncWorks = () => put({ lines: worksNow.lines });

  async function addPhotos(files: FileList | null) {
    setProblem('');
    for (const f of Array.from(files ?? [])) {
      if ((useSurveys.getState().box.drafts[id]?.draft.photos?.length ?? 0) >= MAX_PHOTOS) { setProblem(`An evaluation keeps at most ${MAX_PHOTOS} photos.`); break; }
      try {
        const p = await shrinkPhoto(f);
        if (!/^data:image\/(jpeg|png|webp);base64,/.test(p)) throw new Error('That picture could not be used. Take it again.');
        if (p.length > 2_000_000) throw new Error('That picture is too large. Take it again.');
        await useSurveys.getState().addPhoto(id, p, await imageSize(p));
      } catch (err) { setProblem(err instanceof Error ? err.message : 'That picture could not be used.'); }
    }
  }
  async function addVideo(f: File | undefined) {
    setProblem('');
    if (!f) return;
    const kind = videoKind(f);
    if (!kind) { setProblem('Record the video as MP4 or MOV.'); return; }
    if (f.size > MAX_VIDEO_BYTES) { setProblem('That video is too long. Keep it under 25 MB (about a minute).'); return; }
    try { await useSurveys.getState().addVideo(id, f, kind); } catch { setProblem('The video could not be kept on this phone. Record a shorter one.'); }
  }
  async function sendIt() {
    setConfirming(false);
    setProblem('');
    const r = await store.send(id);
    if (r === 'sent') { setSaid(useSurveys.getState().said[id] ?? 'Sent to the office.'); void live.reload(); }
    else if (r === 'kept') setSaid('On this phone. It goes to the office by itself when there is signal.');
    else setProblem(useSurveys.getState().box.sends.find((x) => x.surveyId === id)?.refused ?? 'The office did not take it.');
  }

  if (!s && !local) {
    return (
      <div className="screen">
        <OfflineNote asOf={live.asOf} what="the evaluation" />
        <div className="card muted-text" role="status">{live.error ?? 'Loading…'}</div>
      </div>
    );
  }

  const saveWords = local?.refused ? `The office did not take it: ${local.refused}`
    : (sendJob && !sendJob.refused) ? `Sending to the office${store.progress[id] ? ` · video ${store.progress[id]}` : ''}…`
    : local?.dirty ? (store.syncing ? 'Saving…' : 'Saved on this phone')
    : local?.savedAt ? 'Saved' : '';

  return (
    <div className="screen" data-testid="survey" data-ref={s?.ref}>
      <datalist id="sv-pipe-sizes">{PIPE_SIZES.map((x) => <option key={x} value={x} />)}</datalist>
      <datalist id="sv-pipe-types">{PIPE_TYPES.map((x) => <option key={x} value={x} />)}</datalist>
      <button className="btn btn-ghost" style={{ width: 'auto', alignSelf: 'flex-start' }} onClick={() => navigate('/technician/surveys')} data-testid="sv-back">All evaluations</button>
      <OfflineNote asOf={live.asOf} what="the evaluation" />

      {s && (closed || s.status === 'revise' || s.status === 'submitted') && (
        <div className="card stack--sm" role="status" data-testid="sv-office"
          style={{ borderLeft: `3px solid var(${s.status === 'revise' || s.status === 'blocked' ? '--pf-amber-line' : '--pf-green-line'})` }}>
          <div style={{ font: '600 14px/1.4 Inter', color: 'var(--pf-ink)' }}>
            {s.statusWords}{s.submittedVersion && (s.status === 'submitted' || s.status === 'approved') ? ` · version ${s.submittedVersion}` : ''}
          </div>
          {s.statusReason && <div style={{ font: '500 14px/1.45 Inter', color: 'var(--pf-ink)' }} data-testid="sv-office-reason">{s.statusReason}</div>}
        </div>
      )}
      {local?.conflict && (
        <div className="card stack--sm" role="alert" data-testid="sv-conflict" style={{ borderLeft: '3px solid var(--pf-amber-line)' }}>
          <div style={{ font: '500 14px/1.45 Inter', color: 'var(--pf-ink)' }}>This notebook was changed on another phone first.</div>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button className="btn btn-primary" style={{ width: 'auto' }} onClick={() => store.keepMine(id)} data-testid="sv-keep-mine">Keep this phone's</button>
            <button className="btn btn-secondary" style={{ width: 'auto' }} onClick={() => store.takeTheirs(id)} data-testid="sv-take-theirs">Use the other copy</button>
          </div>
        </div>
      )}
      {waiting.refused && !local?.refused && (
        <div className="card stack--sm" role="alert" data-testid="sv-refused" style={{ borderLeft: '3px solid var(--pf-red-line)' }}>
          <div style={{ font: '500 14px/1.45 Inter', color: 'var(--pf-ink)' }}>The office did not take it: {waiting.refused}</div>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button className="btn btn-outline-action" style={{ width: 'auto' }} onClick={() => store.retry(id)}>Try again</button>
            {sendJob?.refused && <button className="btn btn-secondary" style={{ width: 'auto' }} onClick={() => store.cancelSend(id)}>Keep working on it</button>}
          </div>
        </div>
      )}

      {s && (
        <div className="card stack--sm" data-testid="sv-job">
          <div style={{ font: '600 16px/1.35 Inter', color: 'var(--pf-ink)' }}>{s.customer.name}</div>
          {(s.customer.address || s.customer.area) && <div className="muted-text">{[s.customer.address, s.customer.area].filter(Boolean).join(', ')}</div>}
          {s.customer.phone && <div className="muted-text" style={{ userSelect: 'all' }}>{s.customer.phone}</div>}
          <div className="muted-text" style={{ fontSize: 12.5 }}>{[s.purposeWords, s.order?.ref, s.visitOn].filter(Boolean).join(' · ')}</div>
          {s.officeNote && <div style={{ font: '500 14px/1.45 Inter', color: 'var(--pf-ink)' }} data-testid="sv-office-note">The office: {s.officeNote}</div>}
          {s.order?.notes && <div style={{ font: '500 13.5px/1.45 Inter', color: 'var(--pf-ink)' }}>{s.order.notes}</div>}
        </div>
      )}

      <div className="kicker">What you found</div>
      <div className="card stack--sm">
        <textarea className="input" rows={6} style={{ minHeight: 140, padding: 12, resize: 'vertical' }} value={nb.notes ?? ''} disabled={readOnly}
          aria-label="What you found" data-testid="sv-notes" onChange={(e) => put({ notes: e.target.value })} />
        <label className="field">
          <span className="kicker">What the customer wants</span>
          <input className="input" value={nb.customerWants ?? ''} disabled={readOnly} data-testid="sv-wants" onChange={(e) => put({ customerWants: e.target.value })} />
        </label>
      </div>

      <div className="kicker">The site{nb.from ? ` · from ${nb.from}` : ''}</div>
      <div className="card stack--sm">
        <label className="field">
          <span className="kicker">Water source</span>
          <select className="input" value={facts.waterSource ?? ''} disabled={readOnly} data-testid="sv-source" onChange={(e) => setFacts({ waterSource: (e.target.value || null) as SurveyFacts['waterSource'] })}>
            <option value="">—</option>
            {SOURCES.map(([v, w]) => <option key={v} value={v}>{w}</option>)}
          </select>
        </label>
        {(facts.waterSource === 'other' || facts.waterSource === 'mixed') && (
          <input className="input" aria-label="Water source: which" placeholder="Which" value={facts.waterSourceNote ?? ''} disabled={readOnly} onChange={(e) => setFacts({ waterSourceNote: e.target.value })} />
        )}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: 12 }}>
          {READINGS.map(([k, label, unit]) => (
            <Reading key={k} k={k} label={label} unit={unit} r={facts[k] as SurveyReading | undefined} last={prev[k] as SurveyReading | undefined}
              disabled={readOnly} set={(r) => setFacts({ [k]: r } as Partial<SurveyFacts>)} />
          ))}
        </div>
        <div className="row" style={{ gap: 8 }}>
          <label className="field" style={{ flex: '1 1 0', minWidth: 0 }}>
            <span className="kicker">Main pipe size</span>
            <input className="input" list="sv-pipe-sizes" value={facts.mainPipeSize ?? ''} disabled={readOnly} data-testid="sv-main-size" onChange={(e) => setFacts({ mainPipeSize: e.target.value })} />
          </label>
          <label className="field" style={{ flex: '1 1 0', minWidth: 0 }}>
            <span className="kicker">Main pipe type</span>
            <input className="input" list="sv-pipe-types" value={facts.mainPipeType ?? ''} disabled={readOnly} data-testid="sv-main-type" onChange={(e) => setFacts({ mainPipeType: e.target.value })} />
          </label>
        </div>
        {([['plumbing', 'Plumbing'], ['space', 'Space'], ['fittedAt', 'Where it will be fitted'], ['existing', 'What is there now'], ['access', 'Access']] as const).map(([k, w]) => (
          <label key={k} className="field">
            <span className="kicker">{w}</span>
            <input className="input" value={(facts[k] as string | undefined) ?? ''} disabled={readOnly} data-testid={`sv-${k}`} onChange={(e) => setFacts({ [k]: e.target.value } as Partial<SurveyFacts>)} />
          </label>
        ))}
        <div className="field">
          <span className="kicker">Power</span>
          <div className="seg seg--full" role="group" aria-label="Power">
            {POWER.map(([v, w]) => (
              <button key={v} className={`seg-btn ${facts.power === v ? 'active' : ''}`} aria-pressed={facts.power === v} disabled={readOnly} data-power={v}
                onClick={() => setFacts({ power: facts.power === v ? null : v })}>{w}</button>
            ))}
          </div>
          {facts.power && facts.power !== 'at_hand' && (
            <input className="input" aria-label="Power: note" placeholder="Note" value={facts.powerNote ?? ''} disabled={readOnly} onChange={(e) => setFacts({ powerNote: e.target.value })} />
          )}
        </div>
      </div>

      <div className="kicker">What is needed</div>
      {lines.map((l, i) => (
        <LineCard key={l.id} l={l} n={i} items={cat.data?.items ?? []} disabled={readOnly}
          set={(x) => setLine(i, x)} remove={() => put({ lines: lines.filter((_, n) => n !== i) })} />
      ))}
      {!readOnly && (
        <button className="btn btn-outline-action" data-testid="sv-add-line"
          onClick={() => put({ lines: [...lines, { id: uid(), action: 'install', name: '' }] })}>Add a line</button>
      )}
      {/* Site works with no drawing behind them (a roof, digging, drilling): a typed line each, with the unit it is counted in. */}
      {!readOnly && (
        <select className="input" aria-label="Add site work" value="" data-testid="sv-add-work"
          onChange={(e) => { const w = WORK_PICKS.find(([words]) => words === e.target.value); if (w) put({ lines: [...lines, { id: `${WORK_PICK}${uid()}`, action: 'install', name: w[0], qty: 1, unit: w[1] }] }); }}>
          <option value="">Add site work</option>
          {WORK_PICKS.map(([words]) => <option key={words}>{words}</option>)}
        </select>
      )}

      <div className="kicker">Photos · {photos.length} of {MAX_PHOTOS}</div>
      <div className="card stack--sm">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 10 }}>
          {photos.map((p, i) => {
            const onPhone = box.photos.find((x) => x.photoId === p.id);
            return (
              <div key={p.id} className="stack--sm" data-testid="sv-photo" data-photo={p.id}>
                <Thumb surveyId={id} photo={p} />
                {drawingsOn && <button className="btn btn-outline-action" style={{ minHeight: 34, padding: '2px 8px' }} data-testid="sv-markup-open" onClick={() => setMarking(p.id)}>
                  {(p.marks?.length ?? 0) ? `Marks · ${p.marks!.length}` : readOnly ? 'View' : 'Mark up'}</button>}
                {onPhone && <span className="muted-text" style={{ fontSize: 11.5 }} data-testid="sv-photo-waiting">{onPhone.refused ? onPhone.refused : 'On this phone'}</span>}
                {/* V10.1 CO-7b (spec §J3): what it shows and where. */}
                <select className="input" style={{ minHeight: 38, fontSize: 13 }} aria-label={`Photo ${i + 1}: what it shows`} data-testid="sv-photo-label-pick" value={p.label ?? ''} disabled={readOnly}
                  onChange={(e) => put({ photos: photos.map((x) => (x.id === p.id ? { ...x, label: (e.target.value || null) as PhotoLabel | null } : x)) })}>
                  <option value="">What it shows</option>
                  {PHOTO_LABELS.map(([k, words]) => <option key={k} value={k}>{words}</option>)}
                </select>
                <input className="input" style={{ minHeight: 38, fontSize: 13 }} placeholder="Where" aria-label={`Photo ${i + 1}: where`} data-testid="sv-photo-place" value={p.place ?? ''} disabled={readOnly} maxLength={120}
                  onChange={(e) => put({ photos: photos.map((x) => (x.id === p.id ? { ...x, place: e.target.value } : x)) })} />
                <input className="input" style={{ minHeight: 38, fontSize: 13 }} placeholder="Caption" aria-label={`Photo ${i + 1}: caption`} value={p.caption ?? ''} disabled={readOnly}
                  onChange={(e) => put({ photos: photos.map((x) => (x.id === p.id ? { ...x, caption: e.target.value } : x)) })} />
                {!readOnly && <button className="btn btn-ghost" style={{ padding: '2px 8px', minHeight: 32 }} aria-label={`Remove photo ${i + 1}`}
                  onClick={() => store.removePhoto(id, p.id, !onPhone)}>Remove</button>}
              </div>
            );
          })}
        </div>
        {!readOnly && photos.length < MAX_PHOTOS && (
          <label className="btn btn-outline-action" style={{ display: 'flex', width: '100%', justifyContent: 'center', alignItems: 'center', cursor: 'pointer' }}>
            {photos.length ? 'Add photos' : 'Take a photo'}
            <input type="file" accept="image/*" capture="environment" multiple data-testid="sv-photo-input" style={{ display: 'none' }}
              onChange={(e) => { void addPhotos(e.target.files); e.target.value = ''; }} />
          </label>
        )}
      </div>

      {drawingsOn && <>
      <div className="kicker">Layout{layout.items.length ? ` · ${layout.items.length} part${layout.items.length === 1 ? '' : 's'}, ${layout.pipes.length} pipe${layout.pipes.length === 1 ? '' : 's'}` : ''}</div>
      <div className="card stack--sm" data-testid="sv-layout">
        {layout.items.length > 0 && (
          <div style={{ position: 'relative', borderRadius: 8, overflow: 'hidden', border: '1px solid var(--pf-hairline)', background: '#fff' }} data-testid="sv-layout-preview">
            {bgSrc && <img src={bgSrc} alt="" style={{ position: 'absolute', left: 0, top: 0, width: '100%', height: `${previewShare * 100}%`, objectFit: 'cover', opacity: 0.45 }} />}
            <div aria-hidden="true" style={{ position: 'relative' }} dangerouslySetInnerHTML={{ __html: previewSvg.replace(/ width="\d+" height="\d+"/, ' width="100%" style="display:block;height:auto"') }} />
          </div>
        )}
        <button className="btn btn-outline-action" data-testid="sv-layout-open" onClick={() => setDrawing(true)}>{layout.items.length ? (readOnly ? 'View the layout' : 'Change the layout') : 'Draw the layout'}</button>
        {(layout.items.length > 0 || !readOnly) && (
          <details data-testid="sv-parts-pipes-details">
            <summary style={{ cursor: 'pointer', font: '600 14px/1.4 Inter', padding: '6px 0' }}>Parts and pipes</summary>
            <SurveyPartsPipes layout={layout} set={setLayout} readOnly={readOnly} />
          </details>
        )}
      </div>
      </>}

      {/* The site works the drawing calls for (a roof with its size, covers, the trench by the metre, holes through walls):
          one press puts them under What is needed, where the office quotes and buys from them. */}
      {(works.length > 0 || (!readOnly && worksNow.gone.length > 0)) && (<>
        <div className="kicker">Site works</div>
        <div className="card stack--sm" data-testid="sv-works">
          {works.map((w) => <div key={w.key} data-testid="sv-work" style={{ font: '500 14px/1.4 Inter' }}>{w.words}</div>)}
          {!readOnly && worksToDo && <button className="btn btn-outline-action" data-testid="sv-works-add" onClick={syncWorks}>
            {worksStale ? 'Update What is needed' : 'Add to What is needed'}</button>}
        </div>
      </>)}

      <div className="kicker">Video</div>
      <div className="card stack--sm" data-testid="sv-video">
        {nb.video ? (
          <>
            <div style={{ font: '500 14px/1.45 Inter', color: 'var(--pf-ink)' }} data-testid="sv-video-state">
              {videoJob ? (videoJob.refused ? `The office did not take it: ${videoJob.refused}` : store.progress[id] ? `Going to the office: ${store.progress[id]}` : `On this phone (${(videoJob.size / 1024 / 1024).toFixed(1)} MB)`)
                : 'At the office'}
            </div>
            <input className="input" placeholder="Caption" aria-label="Video: caption" value={nb.video.caption ?? ''} disabled={readOnly}
              onChange={(e) => put({ video: { ...nb.video!, caption: e.target.value } })} />
            {!readOnly && <button className="btn btn-ghost" onClick={() => store.removeVideo(id, nb.video!.id, !videoJob)} data-testid="sv-video-remove">Remove the video</button>}
          </>
        ) : !readOnly ? (
          <label className="btn btn-outline-action" style={{ display: 'flex', width: '100%', justifyContent: 'center', alignItems: 'center', cursor: 'pointer' }}>
            Record a video
            <input type="file" accept="video/mp4,video/quicktime,video/webm,video/*" capture="environment" data-testid="sv-video-input" style={{ display: 'none' }}
              onChange={(e) => { void addVideo(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
        ) : <div className="muted-text">No video.</div>}
      </div>

      {problem && <div className="card" role="alert" style={{ color: 'var(--pf-danger, #b42318)' }} data-testid="sv-problem">{problem}</div>}
      {said && <div className="card" role="status" data-testid="sv-said">{said}</div>}

      <div className="card stack--sm" style={{ position: 'sticky', bottom: 8 }}>
        {saveWords && <div className="muted-text" data-testid="sv-save-state">{saveWords}</div>}
        {!readOnly && (!confirming ? (
          <button className="btn btn-primary" disabled={!hasContent(nb)} onClick={() => setConfirming(true)} data-testid="sv-send">Send to the office</button>
        ) : (
          <div className="stack--sm">
            <div style={{ font: '500 14px/1.45 Inter', color: 'var(--pf-ink)' }}>
              Send {lines.length} line{lines.length === 1 ? '' : 's'}, {photos.length} photo{photos.length === 1 ? '' : 's'}{nb.video ? ' and the video' : ''}?
            </div>
            {layoutAsks.length > 0 && (
              <div className="stack--sm" data-testid="sv-send-checks">
                <span className="kicker">Layout</span>
                <ul style={{ margin: 0, paddingLeft: 18, font: '400 13px/1.45 Inter', color: 'var(--pf-ink)' }}>
                  {layoutAsks.map((c, i) => <li key={`${c.code}${i}`} data-check={c.code}>{c.words}</li>)}
                </ul>
              </div>
            )}
            <div className="row" style={{ gap: 8 }}>
              <button className="btn btn-primary" onClick={() => void sendIt()} data-testid="sv-send-confirm">Send it</button>
              <button className="btn btn-secondary" onClick={() => setConfirming(false)}>Back</button>
            </div>
          </div>
        ))}
        {sendJob && !sendJob.refused && (
          <button className="btn btn-outline-action" disabled={store.syncing} onClick={() => void store.flush()}>{store.syncing ? 'Sending…' : 'Try now'}</button>
        )}
      </div>
      {marking && photos.find((p) => p.id === marking) && (
        <MarkupFor surveyId={id} photo={photos.find((p) => p.id === marking)!} readOnly={readOnly}
          onChange={(np) => put({ photos: photos.map((x) => (x.id === np.id ? { ...x, w: np.w, h: np.h, marks: np.marks } : x)) })}
          onClose={() => setMarking(null)} />
      )}
      {drawing && (
        <SurveyLayout layout={layout} photos={photos} photoSrc={(pid) => (pid === layout.background ? bgSrc : null)} readOnly={readOnly} hardness={hardness}
          onChange={setLayout} onClose={() => setDrawing(false)} />
      )}
    </div>
  );
}
