import { useEffect, useMemo, useRef, useState } from 'react';
import { useSurveys } from '../state/surveyStore';
import { ConnectionDiagram } from './ConnectionDiagram';
import {
  CHECK_RESULTS, FINDING_TYPES, WATER_SOURCES, answerKey, calloutModules, calloutProblems, calloutRefs, calloutStatement, calloutVersionOf, emptyCalloutRecord,
  fieldShown, moduleProgress, outcomesFor, proofMet, stepUnsent, cleanCalloutRecord, findingNeedsPhoto, photoLabelWords, calloutDiagrams, CALLOUT_OUTCOMES, CALLOUT_PURPOSES,
  type CalloutBrief, type CalloutRecord, type CheckResult, type FieldAnswer, type FieldDef, type Finding, type FindingPhoto, type TechHistory
} from '@puriflow/shared';

/**
 * V10.1 CO-1 — the call-out card on the technician's phone (spec §C1–§C3, §J). The office's brief decides the steps: Site &
 * source, one step per system, Findings, Outcome. One step shows at a time, with where you are across the top; the step is
 * remembered on the phone, so leaving for the camera, the site notebook or another app comes back to the same place (§C2).
 * Every answer is saved as it is made (typing when it stops), through the job card's own offline queue.
 */

const fmtDay = (d?: string | null) => (d ? new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

/** Before you go: the customer's systems, past visits and anything left open, as the office has them (kept on the phone). */
export function TechHistoryCard({ history, brief }: { history: TechHistory; brief?: CalloutBrief | null }) {
  const [open, setOpen] = useState(true);
  const officeSource = brief ? WATER_SOURCES.find((s) => s.v === brief.source)?.label : null;
  const source = history.waterSource || (officeSource && brief?.source !== 'unknown' ? officeSource : null);
  return (
    <section className="card cc-hist" data-testid="tech-history" aria-labelledby="tech-history-h">
      <button type="button" className="cc-hist__head" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="kicker" id="tech-history-h">Before you go</span>
        <span className="cc-hist__toggle">{open ? 'Hide' : 'Show'}</span>
      </button>
      {open && (
        <div className="stack--sm">
          {(source || history.access) && (
            <dl className="cc-facts">
              {source && <><dt>Water source</dt><dd data-testid="tech-history-source">{source}</dd></>}
              {history.access && <><dt>Access</dt><dd>{history.access}</dd></>}
            </dl>
          )}
          {history.systems.length > 0 && (
            <div data-testid="tech-history-systems">
              <div className="cc-sub">On site</div>
              {history.systems.map((s, i) => (
                <div key={i} className="cc-hist__sys">
                  <div className="cc-hist__title">{s.label}</div>
                  {s.installedOn && <div className="muted-text">Installed {fmtDay(s.installedOn)}</div>}
                  {[...(s.housings ?? []), ...(s.vessels ?? []), ...(s.equipment ?? [])].map((h, j) => <div key={`h${j}`} className="muted-text" data-testid="tech-history-housing">{h}</div>)}
                  {(s.parts ?? []).length > 0 && (
                    <ul className="cc-list">
                      {s.parts!.map((p, j) => (
                        <li key={j}><span>{p.name}</span><span className="muted-text">{p.lastChanged ? `changed ${fmtDay(p.lastChanged)}` : 'no change recorded'}{p.due ? ` · due ${fmtDay(p.due)}` : ''}</span></li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          )}
          {(history.openFindings ?? []).length > 0 && (
            <div data-testid="tech-history-open">
              <div className="cc-sub cc-sub--warn">Found on earlier call-outs</div>
              <ul className="cc-list">
                {history.openFindings!.map((f, i) => <li key={i}><span>{f.text}</span><span className="muted-text">{fmtDay(f.date)}{f.jobRef ? ` · ${f.jobRef}` : ''}</span></li>)}
              </ul>
            </div>
          )}
          <div data-testid="tech-history-visits">
            <div className="cc-sub">Past visits</div>
            {history.visits.length === 0 ? <div className="muted-text">None recorded.</div> : (
              <ul className="cc-list">
                {history.visits.map((v, i) => (
                  <li key={i}><span>{fmtDay(v.date)} · {v.kind}{v.detail ? ` — ${v.detail}` : ''}</span><span className="muted-text">{[v.technician, v.jobRef].filter(Boolean).join(' · ')}</span></li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

type Step = { key: string; title: string; kind: 'module' | 'findings' | 'outcome'; mod?: ReturnType<typeof calloutModules>[number] };

const stepKey = (orderId: string) => `pf-callout-step:${orderId}`;
const readStep = (orderId: string) => { try { return localStorage.getItem(stepKey(orderId)) || ''; } catch { return ''; } };
const keepStep = (orderId: string, key: string) => { try { localStorage.setItem(stepKey(orderId), key); } catch { /* the first step then */ } };

const newFinding = (): Finding => ({ id: `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, type: 'Other', where: '', before: '',
  severity: '', observation: '', action: '', who: '', quote: false });

export function CalloutCard({ orderId, brief, record, onChange, readOnly = false, history = null, sent, unsentWords = 'Not sent yet', photos = null }: {
  orderId: string;
  /** CO-7b: a finding's photos — taken into the job's notebook, shown from it. */
  photos?: FindingPhotos | null;
  brief: CalloutBrief;
  record: CalloutRecord | null;
  /** CO-5 (§C3): the copy the server last confirmed; a step that differs is not at the office yet. Absent: nothing marked. */
  sent?: CalloutRecord | null;
  /** What a step not at the office says: sending, on this phone until there is signal, or refused. */
  unsentWords?: string;
  /** The customer's history: what the record says is on each system (its housings, the lamp's last change), as a hint. */
  history?: TechHistory | null;
  /** settled: a choice made, or typing finished — save it now. */
  onChange: (next: CalloutRecord, settled: boolean) => void;
  readOnly?: boolean;
}) {
  const rec = record ?? emptyCalloutRecord();
  const version = calloutVersionOf(rec);
  /* Stage C (H1): the card as it is now, for what arrives after a wait (a photo kept after the technician typed on). */
  const latest = useRef({ rec, onChange });
  latest.current = { rec, onChange };
  const mods = useMemo(() => calloutModules(brief, version), [brief, version]);
  const steps: Step[] = useMemo(() => [
    ...mods.map((m) => ({ key: m.key, title: m.step, kind: 'module' as const, mod: m })),
    { key: 'findings', title: 'Findings', kind: 'findings' as const },
    { key: 'outcome', title: 'Outcome', kind: 'outcome' as const }
  ], [mods]);
  const [at, setAt] = useState(() => { const k = readStep(orderId); const i = steps.findIndex((s) => s.key === k); return i < 0 ? 0 : i; });
  useEffect(() => { keepStep(orderId, steps[at]?.key ?? ''); }, [at, orderId, steps]);
  const step = steps[Math.min(at, steps.length - 1)]!;
  /* The item open under each step (by the step's key); none chosen yet → the first. */
  const [openGroup, setOpenGroup] = useState<Record<string, string>>({});
  const set = (key: string, a: FieldAnswer | undefined, settled: boolean) => {
    const answers = { ...rec.answers };
    if (a === undefined) delete answers[key]; else answers[key] = a;
    onChange({ ...rec, answers }, settled);
  };
  const progressOf = (s: Step) => s.kind === 'module' ? moduleProgress(s.mod!, rec.answers)
    : s.kind === 'findings' ? { done: rec.findings.length, of: 0 } : { done: rec.outcome?.code ? 1 : 0, of: 1 };
  const purpose = CALLOUT_PURPOSES.find((p) => p.v === brief.purpose)?.label ?? brief.purpose;
  /* CO-5 Stage C (N5): compared as the server keeps it (an answer it tidies is the same answer). */
  const kept = useMemo(() => cleanCalloutRecord(brief, rec), [brief, rec]);
  const onPhone = (key: string) => sent !== undefined && stepUnsent(kept, sent, key);

  return (
    <section className="card cc" data-testid="callout-card" aria-label="Call-out card">
      <div className="cc-head">
        <div className="kicker">{purpose}</div>
        {brief.brief && <div className="cc-brief" data-testid="callout-brief">{brief.brief}</div>}
        {(brief.symptoms ?? []).length > 0 && <div className="cc-hint" data-testid="callout-reported">Customer reported: {brief.symptoms!.join(', ')}</div>}
      </div>
      <nav className="cc-steps" aria-label="Steps">
        {steps.map((s, i) => {
          const p = progressOf(s);
          const state = i === at ? 'now' : s.kind === 'findings' ? (p.done ? 'done' : 'todo') : p.done === 0 ? 'todo' : p.done >= p.of ? 'done' : 'part';
          return (
            <button key={s.key} type="button" className={`cc-step cc-step--${state}`} aria-current={i === at ? 'step' : undefined}
              data-testid={`callout-step-${s.key}`} data-unsent={onPhone(s.key) ? '' : undefined} onClick={() => setAt(i)}>
              <span className="cc-step__n">{i + 1}</span><span className="cc-step__t">{s.title}</span>
              {onPhone(s.key) && <span className="cc-step__wait" role="img" aria-label="Not sent yet" />}
            </button>
          );
        })}
      </nav>

      <div className="cc-body" data-testid={`callout-body-${step.key}`}>
        <h3 className="cc-title">{step.kind === 'module' ? step.mod!.title : step.title}</h3>
        {/* CO-5 (§C3): never a false "saved" — what the office has not received yet says so. */}
        {onPhone(step.key) && <div className="cc-sync" role="status" data-testid="callout-step-unsent">{unsentWords}</div>}
        {step.kind === 'module' && step.mod!.def.summary && (() => {
          const sum = step.mod!.def.summary!((id) => rec.answers[answerKey(step.mod!.key, id)]);
          return sum.length ? <div className="cc-summary" data-testid="callout-summary"><div className="cc-sub">Connections</div>
            <ul className="cc-list">{sum.map((x, i) => <li key={i}>{x.value}</li>)}</ul></div> : null;
        })()}
        {step.kind === 'module' && (() => {
          const mk = step.mod!.key;
          const shown = step.mod!.def.fields.filter((f) => fieldShown(f, mk, rec.answers));
          /* Owner's scenario L10 (Stage C, CO-3): each stage, tank, pump, vessel or run folds under its heading — one open at a
             time, each heading with how far it has got — so six vessels are six headings, not eleven screens. */
          const folds = [...new Set(shown.filter((f) => f.fold).map((f) => f.group!))];
          /* Nothing chosen yet → the first item open; closed by hand ('') → none open. */
          const chosen = openGroup[mk];
          const open = chosen === '' ? '' : chosen !== undefined && folds.includes(chosen) ? chosen : folds[0];
          /* An item still needing something — by this step's own fields (never another system's same-named item, V10-CO3-N1). */
          const refsHere = step.mod!.system ? calloutRefs(brief, step.mod!.system.id, rec.answers) : [];
          const fieldNeeds = (f: FieldDef) => {
            const a = rec.answers[answerKey(mk, f.id)];
            if (f.kind === 'check') return ((a?.result === 'issue' || a?.result === 'not-tested') && !String(a?.note ?? '').trim()) || !proofMet(f, mk, rec.answers);
            return f.kind === 'ref' && !!a?.v && !refsHere.includes(String(a.v));
          };
          const groupNeeds = (g: string) => shown.some((f) => f.group === g && fieldNeeds(f));
          const progressOfGroup = (g: string) => { const fs = shown.filter((f) => f.group === g);
            return `${fs.filter((f) => isAnswered(rec.answers[answerKey(mk, f.id)])).length} of ${fs.length}`; };
          return shown.map((f, i) => {
            const head = f.group && f.group !== shown[i - 1]?.group;
            const hidden = f.fold && f.group !== open;
            /* A folded item draws only its heading — no empty rows left behind. */
            if (hidden && !head) return null;
            return (
              <div key={f.id} className="cc-fieldwrap">
                {head && (f.fold
                  /* Stage C (CO-3 R2-3): the accordion pattern — a heading holding its button — so a screen reader still moves
                     from heading to heading. */
                  ? <h4 className="cc-group-h">
                      <button type="button" className={`cc-group cc-group--fold${groupNeeds(f.group!) ? ' cc-group--need' : ''}`} aria-expanded={f.group === open}
                        data-testid="callout-fold" aria-label={`${f.group}, ${progressOfGroup(f.group!)} answered${groupNeeds(f.group!) ? ', still required' : ''}`}
                        onClick={() => setOpenGroup((o) => ({ ...o, [mk]: f.group === open ? '' : f.group! }))}>
                        <span data-testid="callout-group">{f.group}</span>
                        <span className="cc-group__n">{progressOfGroup(f.group!)}</span>
                      </button>
                    </h4>
                  : <div className="cc-group" role="heading" aria-level={4} data-testid="callout-group">{f.group}</div>)}
                {!hidden && <FieldRow f={f} k={answerKey(mk, f.id)} a={rec.answers[answerKey(mk, f.id)]} readOnly={readOnly}
                  refs={f.kind === 'ref' && step.mod!.system ? calloutRefs(brief, step.mod!.system.id, rec.answers) : undefined}
                  hint={hintFor(f, step.mod!.def.id, brief, step.mod!.system?.id, history)} proofOk={proofMet(f, mk, rec.answers)} onSet={set} />}
              </div>
            );
          });
        })()}
        {/* CO-8 (§G5): the system's connections, drawn from the runs as they are typed. */}
        {step.kind === 'module' && step.mod!.def.id === 'bh-pipes' && calloutDiagrams(brief, rec)
          .filter((d) => d.system === (step.mod!.system?.label ?? step.mod!.title)).map((d) => <ConnectionDiagram key={d.system} d={d} />)}
        {step.kind === 'findings' && <Findings list={rec.findings} readOnly={readOnly} version={version} photos={photos}
          onChange={(findings, settled) => onChange({ ...rec, findings }, settled)}
          onPhoto={(findingId, p) => { const { rec: r, onChange: oc } = latest.current;
            oc({ ...r, findings: r.findings.map((f) => (f.id === findingId ? { ...f, photos: [...(f.photos ?? []), p].slice(0, 10) } : f)) }, true); }} />}
        {step.kind === 'outcome' && <Outcome brief={brief} rec={rec} readOnly={readOnly} onChange={(outcome, settled) => onChange({ ...rec, outcome }, settled)} />}
      </div>

      <div className="cc-nav">
        <button type="button" className="btn btn-ghost" disabled={at === 0} onClick={() => setAt(at - 1)} data-testid="callout-back">Back</button>
        {at < steps.length - 1
          ? <button type="button" className="btn btn-primary" onClick={() => setAt(at + 1)} data-testid="callout-next">Next: {steps[at + 1]!.title}</button>
          : <span className="muted-text">Review and sign below</span>}
      </div>
    </section>
  );
}

const isAnswered = (a: FieldAnswer | undefined) => !!a && (a.result !== undefined || (Array.isArray(a.v) ? a.v.length > 0
  : a.v !== undefined && a.v !== null && String(a.v).trim() !== '') || !!(a.dims && (a.dims.h || a.dims.w || a.dims.d)));

function hintFor(f: FieldDef, moduleId: string, brief: CalloutBrief, systemId: string | undefined, history: TechHistory | null): string | null {
  if (moduleId === 'site' && f.id === 'source' && brief.source !== 'unknown') return `Office: ${WATER_SOURCES.find((s) => s.v === brief.source)?.label}`;
  /* CO-2: what the record says is on this system — a hint, never an answer (the technician records what is there). A UV's
     own id is its system's with "-uv" (as Ops books it). */
  const base = systemId?.replace(/-uv$/, '');
  const sys = base ? history?.systems.find((s) => s.id === base) : undefined;
  if (!sys) return null;
  if (f.id === 'stages' && moduleId.startsWith('house-') && (sys.housings ?? []).length) return `On record: ${sys.housings!.join('; ')}`;
  /* CO-3: a borehole's vessels and tank as the record has them. */
  if (f.id === 'count' && moduleId.startsWith('bh-vessels') && (sys.vessels ?? []).length) return `On record: ${sys.vessels!.join('; ')}`;
  if (f.id === 'count' && moduleId === 'bh-tanks') { const t = (sys.equipment ?? []).filter((x) => /tank/i.test(x)); return t.length ? `On record: ${t.join('; ')}` : null; }
  /* CO-4: a commercial RO plant's capacity and membranes as recorded. */
  if ((f.id === 'elements' && moduleId === 'roc-check') || (f.id === 'existingNotes' && moduleId === 'roc-survey')) {
    const e = (sys.equipment ?? []).filter((x) => /^(Capacity|Membranes)/.test(x)); return e.length ? `On record: ${e.join('; ')}` : null; }
  if (f.id === 'count' && moduleId === 'bh-pumps') { const p = (sys.equipment ?? []).filter((x) => /pump/i.test(x)); return p.length ? `On record: ${p.join('; ')}` : null; }
  if (f.id === 'lampDate' && moduleId === 'uv-check') {
    const lamp = (sys.parts ?? []).find((p) => /uv/i.test(p.name));
    return lamp ? `On record: ${lamp.lastChanged ? `changed ${fmtDay(lamp.lastChanged)}` : 'no change recorded'}` : null;
  }
  return null;
}

/* On the button, short enough for five across a phone; the full words are its name (and the report's). */
const SHORT: Record<CheckResult, string> = { pass: 'Pass', issue: 'Issue', 'not-tested': 'Not tested', 'not-accessible': 'No access', na: 'N/A' };
/* Stage C B2: a reading is kept as typed ("2." on its way to 2.5) and becomes a number when the box is left — a controlled
   number would drop the point and record 25 for 2.5. */
function NumInput({ value, onCommit, disabled, testId, id, label }: { value: number | null | undefined; onCommit: (n: number | null) => void;
  disabled?: boolean; testId?: string; id?: string; label?: string }) {
  const shown = value === null || value === undefined ? '' : String(value);
  const [text, setText] = useState(shown);
  const [typing, setTyping] = useState(false);
  useEffect(() => { if (!typing) setText(shown); }, [shown, typing]);
  return (
    <input id={id} className="input" inputMode="decimal" disabled={disabled} value={text} data-testid={testId} aria-label={label}
      onFocus={() => setTyping(true)}
      onChange={(e) => { const t = e.target.value.replace(/,/g, '.').replace(/[^\d.]/g, ''); const i = t.indexOf('.'); setText(i < 0 ? t : t.slice(0, i + 1) + t.slice(i + 1).replace(/\./g, '')); }}
      onBlur={() => { setTyping(false); const n = text === '' || text === '.' ? null : Number(text); onCommit(n !== null && Number.isFinite(n) ? n : null); }} />
  );
}

const NOTE_ASK: Partial<Record<CheckResult, string>> = { issue: 'What is wrong', 'not-tested': 'Why not tested', 'not-accessible': 'Why (optional)' };

function FieldRow({ f, k, a, readOnly, hint, proofOk = true, refs, onSet }: { f: FieldDef; k: string; a: FieldAnswer | undefined; readOnly: boolean; hint: string | null;
  proofOk?: boolean; refs?: string[]; onSet: (key: string, a: FieldAnswer | undefined, settled: boolean) => void }) {
  const id = `cc-${k.replace(/[^a-z0-9]/gi, '-')}`;
  /* Under a stage's heading the short words ("Housing"); the full words stay its accessible name and the report's. */
  const label = <label className="cc-label" htmlFor={f.kind === 'number' || f.kind === 'text' ? id : undefined} id={`${id}-l`}>
    {f.short ? <><span aria-hidden="true">{f.short}</span><span className="cc-sr">{f.label}</span></> : f.label}</label>;
  const hintEl = hint ? <div className="cc-hint" id={`${id}-hint`} data-testid="callout-hint">{hint}</div> : null;
  const described = hint ? `${id}-hint` : undefined;
  if (f.kind === 'check') {
    /* Stage C S3: a Pass that needs its proof asks for it (how the dose was checked; the lab reference). */
    const need = a?.result && (NOTE_ASK[a.result] ?? (a.result === 'pass' && f.proof ? f.proof.need : undefined));
    const missing = ((a?.result === 'issue' || a?.result === 'not-tested') && !String(a.note ?? '').trim()) || !proofOk;
    return (
      <div className="cc-field" data-testid="callout-field" data-key={k} data-result={a?.result ?? ''}>
        {label}
        <div role="group" aria-labelledby={`${id}-l`} className="cc-seg">
          {CHECK_RESULTS.map((r) => (
            <button key={r.v} type="button" disabled={readOnly} aria-pressed={a?.result === r.v} className={`cc-seg__b cc-seg__b--${r.v}`}
              data-testid={`callout-result-${r.v}`} aria-label={r.label}
              onClick={() => onSet(k, a?.result === r.v ? undefined : { result: r.v, note: r.v === 'pass' || r.v === 'na' ? '' : a?.note ?? '' }, true)}>
              {SHORT[r.v]}
            </button>
          ))}
        </div>
        {need && (
          <textarea className={`input${missing ? ' input--need' : ''}`} rows={2} maxLength={600} disabled={readOnly} placeholder={need} aria-label={`${need}: ${f.label}`}
            data-testid="callout-note" value={a?.note ?? ''}
            onChange={(e) => onSet(k, { ...a, note: e.target.value }, false)} onBlur={(e) => onSet(k, { ...a, note: e.target.value.trim() }, true)} />
        )}
      </div>
    );
  }
  if (f.kind === 'choice' || f.kind === 'multi' || f.kind === 'ref') {
    /* A pipe run's ends: the things on this card (an end no longer on it stays shown, so it can be changed). */
    const stale = f.kind === 'ref' && !!a?.v && !(refs ?? []).includes(String(a.v));
    const options = f.kind === 'ref' ? [...(refs ?? []), ...(stale ? [String(a!.v)] : [])] : f.options!;
    const vals = f.kind === 'multi' ? (Array.isArray(a?.v) ? a!.v as string[] : []) : a?.v ? [String(a.v)] : [];
    const tap = (o: string) => {
      if (f.kind === 'multi') { const next = vals.includes(o) ? vals.filter((x) => x !== o) : [...vals, o]; onSet(k, next.length ? { v: next } : undefined, true); }
      else onSet(k, vals[0] === o ? undefined : { v: o }, true);
    };
    return (
      <div className="cc-field" data-testid="callout-field" data-key={k}>
        {label}{hintEl}
        <div role="group" aria-labelledby={`${id}-l`} aria-describedby={described} className="cc-chips">
          {options.map((o) => (
            <button key={o} type="button" disabled={readOnly} aria-pressed={vals.includes(o)} className={`cc-chip${stale && o === String(a?.v) ? ' cc-chip--stale' : ''}`} onClick={() => tap(o)}>{o}</button>
          ))}
        </div>
        {stale && <div className="cc-hint cc-hint--warn" data-testid="callout-stale">{String(a!.v)} is no longer on this card. Choose again.</div>}
      </div>
    );
  }
  if (f.kind === 'number' || f.kind === 'dims') {
    const how = (
      <div role="group" aria-label={`How: ${f.label}`} className="cc-how">
        {(['measured', 'estimated'] as const).map((h) => (
          <button key={h} type="button" disabled={readOnly} aria-pressed={a?.how === h} className="cc-chip cc-chip--sm"
            onClick={() => onSet(k, { ...a, how: a?.how === h ? undefined : h }, true)}>{h === 'measured' ? 'Measured' : 'Estimated'}</button>
        ))}
      </div>
    );
    if (f.kind === 'dims') {
      const d = a?.dims ?? {};
      const put = (part: 'h' | 'w' | 'd', n: number | null) => onSet(k, { ...a, dims: { ...d, [part]: n } }, true);
      return (
        <div className="cc-field" data-testid="callout-field" data-key={k}>
          {label}
          <div className="cc-dims">
            {(['h', 'w', 'd'] as const).map((p) => (
              <label key={p} className="cc-unit">
                <span className="cc-unit__l">{p === 'h' ? 'Height' : p === 'w' ? 'Width' : 'Depth'}</span>
                <NumInput value={d[p] ?? null} disabled={readOnly} testId={`callout-dim-${p}`} label={`${p === 'h' ? 'Height' : p === 'w' ? 'Width' : 'Depth'}: ${f.label}`}
                  onCommit={(n) => put(p, n)} />
                <span className="cc-unit__u">{f.unit}</span>
              </label>
            ))}
          </div>
          {how}
        </div>
      );
    }
    return (
      <div className="cc-field" data-testid="callout-field" data-key={k}>
        {label}
        <div className="cc-unit cc-unit--one">
          <NumInput id={id} value={typeof a?.v === 'number' ? a.v : null} disabled={readOnly} testId="callout-number"
            onCommit={(n) => {
              /* Stage C (CO-4 B1): leaving a box without changing it changes nothing — an estimate already there stays one. */
              if (n === (typeof a?.v === 'number' ? a.v : null)) return;
              onSet(k, n === null ? (a?.how ? { how: a.how } : undefined) : { ...a, v: n, ...(f.measuredOnly ? { how: 'measured' as const } : {}) }, true);
            }} />
          {f.unit && <span className="cc-unit__u">{f.unit}</span>}
        </div>
        {f.unit && !f.noHow && !f.measuredOnly && how}
        {/* CO-5 (§G1): a lab result's own method and date, once its value is in. */}
        {f.noteLabel && typeof a?.v === 'number' && (<>
          <label className="cc-sub cc-note-l" htmlFor={`${id}-note`}>{f.noteLabel}</label>
          <input id={`${id}-note`} className="input cc-note" maxLength={200} disabled={readOnly} data-testid="callout-number-note"
            value={a.note ?? ''}
            onChange={(e) => onSet(k, { ...a, note: e.target.value }, false)}
            onBlur={(e) => { const t = e.target.value.trim(); onSet(k, t ? { ...a, note: t } : { v: a.v, ...(a.how ? { how: a.how } : {}) }, true); }} />
        </>)}
      </div>
    );
  }
  return (
    <div className="cc-field" data-testid="callout-field" data-key={k}>
      {label}{hintEl}
      <textarea id={id} className="input" rows={2} maxLength={600} disabled={readOnly} aria-describedby={described} value={typeof a?.v === 'string' ? a.v : ''}
        onChange={(e) => onSet(k, e.target.value ? { v: e.target.value } : undefined, false)} onBlur={(e) => onSet(k, e.target.value.trim() ? { v: e.target.value.trim() } : undefined, true)} />
    </div>
  );
}

const SEVERITY = [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['unsafe', 'Unsafe']] as const;
const BEFORE = [['yes', 'Yes'], ['no', 'No'], ['uncertain', 'Not sure']] as const;
const WHO = [['puriflow', 'Puriflow'], ['customer', 'Customer'], ['plumber', 'Plumber'], ['electrician', 'Electrician'], ['supplier', 'Supplier']] as const;

/** CO-7b: what the card needs of the job's notebook for a finding's photos. */
export interface FindingPhotos {
  add: (f: Finding, file: File) => Promise<FindingPhoto>;
  src: (photoId: string) => Promise<string | null>;
  /** Where the photo stands (on the phone, sent, refused, no longer in the notebook) and its label there. */
  state: (photoId: string) => { state: 'sent' | 'waiting' | 'refused' | 'gone' | 'unknown'; why?: string; label?: string | null; place?: string };
}
const PHOTO_STATE_WORDS: Record<string, string> = { waiting: 'On this phone', refused: 'Not taken by the office', gone: 'No longer in the notebook' };

/* CO-7b: a finding's photo, from the job's notebook (kept on the phone until sent); its label as the notebook has it. */
function FindingThumb({ id, fallbackLabel, photos, onRemove }: { id: string; fallbackLabel: string; photos: FindingPhotos; onRemove?: () => void }) {
  useSurveys((s) => s.box);   /* re-read as the notebook sends or changes */
  const st = photos.state(id);
  const [url, setUrl] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  useEffect(() => { let live = true; void photos.src(id).then((u) => { if (live) { setUrl(u); setTried(true); } }); return () => { live = false; }; }, [id, photos]);
  const label = photoLabelWords(st.label) || fallbackLabel;
  return (
    <div className="cc-photo" data-testid="callout-finding-photo" data-state={st.state}>
      {url ? <img src={url} alt={label || 'Finding photo'} /> : <span className="muted-text">{tried ? 'Not on this phone' : '…'}</span>}
      <span className="cc-photo-label">{[label, st.place].filter(Boolean).join(' · ')}</span>
      {PHOTO_STATE_WORDS[st.state] && <span className={`cc-photo-state${st.state === 'gone' || st.state === 'refused' ? ' is-bad' : ''}`} data-testid="callout-finding-photo-state">
        {PHOTO_STATE_WORDS[st.state]}{st.why ? `: ${st.why}` : ''}</span>}
      {onRemove && <button type="button" className="btn btn-ghost cc-mini" aria-label="Take this photo off the finding" onClick={onRemove}>Remove</button>}
    </div>
  );
}

function Findings({ list, readOnly, version, photos, onChange, onPhoto }: { list: Finding[]; readOnly: boolean; version: number;
  photos: FindingPhotos | null; onChange: (next: Finding[], settled: boolean) => void;
  /** Stage C (H1): a photo that arrives after a while is added to the finding as the card is then, never as it was. */
  onPhoto: (findingId: string, photo: FindingPhoto) => void }) {
  const put = (i: number, patch: Partial<Finding>, settled: boolean) => onChange(list.map((f, j) => (j === i ? { ...f, ...patch } : f)), settled);
  const [busy, setBusy] = useState<string[]>([]);
  const [photoErr, setPhotoErr] = useState<Record<string, string>>({});
  const addPhoto = async (f: Finding, file: File | undefined) => {
    if (!file || !photos) return;
    setBusy((b) => [...b, f.id]); setPhotoErr((e) => ({ ...e, [f.id]: '' }));
    try {
      onPhoto(f.id, await photos.add(f, file));
    } catch (err) {
      setPhotoErr((e) => ({ ...e, [f.id]: err instanceof Error ? err.message : 'That photo was not kept. Try again.' }));
    } finally { setBusy((b) => b.filter((x) => x !== f.id)); }
  };
  return (
    <div className="stack--sm" data-testid="callout-findings">
      {list.length === 0 && <div className="muted-text">None recorded.</div>}
      {list.map((f, i) => (
        <div key={f.id} className="cc-finding" data-testid="callout-finding">
          <div className="row row--between">
            <div className="cc-sub">Finding {i + 1}</div>
            {!readOnly && <button type="button" className="btn btn-ghost cc-mini" onClick={() => onChange(list.filter((_, j) => j !== i), true)}>Remove</button>}
          </div>
          <label className="cc-label">Type
            <select className="input" disabled={readOnly} value={f.type} data-testid="callout-finding-type" onChange={(e) => put(i, { type: e.target.value as Finding['type'] }, true)}>
              {FINDING_TYPES.map((t) => <option key={t}>{t}</option>)}
            </select>
          </label>
          <label className="cc-label">Where (system, part or place)
            <input className="input" disabled={readOnly} maxLength={200} value={f.where} onChange={(e) => put(i, { where: e.target.value }, false)} onBlur={(e) => put(i, { where: e.target.value.trim() }, true)} />
          </label>
          <label className="cc-label">What was seen
            <textarea className={`input${f.observation.trim() ? '' : ' input--need'}`} rows={2} maxLength={1000} disabled={readOnly} value={f.observation} data-testid="callout-finding-observation"
              onChange={(e) => put(i, { observation: e.target.value }, false)} onBlur={(e) => put(i, { observation: e.target.value.trim() }, true)} />
          </label>
          <div className="cc-label">There before the visit</div>
          <div className="cc-chips">{BEFORE.map(([v, l]) => <button key={v} type="button" disabled={readOnly} aria-pressed={f.before === v} className="cc-chip" onClick={() => put(i, { before: f.before === v ? '' : v }, true)}>{l}</button>)}</div>
          <div className="cc-label">Severity</div>
          <div className="cc-chips">{SEVERITY.map(([v, l]) => <button key={v} type="button" disabled={readOnly} aria-pressed={f.severity === v} className="cc-chip" onClick={() => put(i, { severity: f.severity === v ? '' : v }, true)}>{l}</button>)}</div>
          <label className="cc-label">Recommended action
            <textarea className="input" rows={2} maxLength={600} disabled={readOnly} value={f.action} onChange={(e) => put(i, { action: e.target.value }, false)} onBlur={(e) => put(i, { action: e.target.value.trim() }, true)} />
          </label>
          <div className="cc-label">Who does it</div>
          <div className="cc-chips">{WHO.map(([v, l]) => <button key={v} type="button" disabled={readOnly} aria-pressed={f.who === v} className="cc-chip" onClick={() => put(i, { who: f.who === v ? '' : v }, true)}>{l}</button>)}</div>
          <label className="cc-check"><input type="checkbox" disabled={readOnly} checked={f.quote} onChange={(e) => put(i, { quote: e.target.checked }, true)} /> Needs a quote</label>
          {/* CO-7b (template v6): the photos that show it; one is needed for High, Unsafe or damage, or a word on why not. */}
          {version >= 6 && (<>
            <div className="cc-label">Photos{findingNeedsPhoto(f, version) ? '' : ' (optional)'}</div>
            {(f.photos ?? []).length > 0 && photos && (
              <div className="cc-photos" data-testid="callout-finding-photos">
                {(f.photos ?? []).map((p) => <FindingThumb key={p.id} id={p.id} fallbackLabel={photoLabelWords(p.label)} photos={photos}
                  onRemove={readOnly ? undefined : () => put(i, { photos: (f.photos ?? []).filter((x) => x.id !== p.id) }, true)} />)}
              </div>
            )}
            {!readOnly && photos && (f.photos ?? []).length < 10 && (
              <label className={`btn btn-outline-action${busy.includes(f.id) ? ' is-busy' : ''}`} style={{ display: 'flex', justifyContent: 'center', cursor: 'pointer' }} data-testid="callout-finding-photo-add">
                {busy.includes(f.id) ? 'Keeping the photo…' : 'Add a photo'}
                <input type="file" accept="image/*" capture="environment" style={{ display: 'none' }} disabled={busy.includes(f.id)} data-testid="callout-finding-photo-input"
                  onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; void addPhoto(f, file); }} />
              </label>
            )}
            {photoErr[f.id] && <div role="alert" className="muted-text" style={{ color: 'var(--pf-danger, #b42318)' }}>{photoErr[f.id]}</div>}
            {findingNeedsPhoto(f, version) && !(f.photos ?? []).length && (
              <label className="cc-label">No photo: why
                <input className={`input${String(f.noPhotoWhy ?? '').trim() ? '' : ' input--need'}`} maxLength={200} disabled={readOnly} value={f.noPhotoWhy ?? ''} data-testid="callout-finding-nophoto"
                  onChange={(e) => put(i, { noPhotoWhy: e.target.value }, false)} onBlur={(e) => put(i, { noPhotoWhy: e.target.value.trim() }, true)} />
              </label>
            )}
          </>)}
        </div>
      ))}
      {!readOnly && <button type="button" className="btn btn-outline-action" data-testid="callout-finding-add" onClick={() => onChange([...list, newFinding()], true)}>Add a finding</button>}
    </div>
  );
}

function Outcome({ brief, rec, readOnly, onChange }: { brief: CalloutBrief; rec: CalloutRecord; readOnly: boolean;
  onChange: (o: NonNullable<CalloutRecord['outcome']>, settled: boolean) => void }) {
  const o = rec.outcome ?? { code: '', reason: '', next: '' };
  const chosen = CALLOUT_OUTCOMES.find((x) => x.v === o.code);
  return (
    <div className="stack--sm" data-testid="callout-outcome">
      <div role="radiogroup" aria-label="Outcome" className="cc-options">
        {outcomesFor(brief.purpose, calloutVersionOf(rec)).map((x) => (
          <button key={x.v} type="button" role="radio" aria-checked={o.code === x.v} disabled={readOnly} className="cc-option" data-testid={`callout-outcome-${x.v}`}
            onClick={() => onChange({ ...o, code: x.v }, true)}>{x.label}</button>
        ))}
      </div>
      <label className="cc-label">{chosen?.reason ? 'Why' : 'Why (optional)'}
        <textarea className={`input${chosen?.reason && !o.reason.trim() ? ' input--need' : ''}`} rows={2} maxLength={600} disabled={readOnly} value={o.reason} data-testid="callout-outcome-reason"
          onChange={(e) => onChange({ ...o, reason: e.target.value }, false)} onBlur={(e) => onChange({ ...o, reason: e.target.value.trim() }, true)} />
      </label>
      <label className="cc-label">Next step for the office
        <textarea className="input" rows={2} maxLength={600} disabled={readOnly} value={o.next}
          onChange={(e) => onChange({ ...o, next: e.target.value }, false)} onBlur={(e) => onChange({ ...o, next: e.target.value.trim() }, true)} />
      </label>
    </div>
  );
}

/** Above the signatures (§J3): what is still required, what was found and what was not tested, and the words the customer signs. */
export function CalloutReview({ brief, record, more = [] }: { brief: CalloutBrief; record: CalloutRecord | null;
  /** CO-7b Stage C (H2): what only this phone can tell (a finding's photo no longer in the notebook). */
  more?: string[] }) {
  const rec = record ?? emptyCalloutRecord();
  const problems = [...calloutProblems(brief, rec), ...more];
  const mods = calloutModules(brief, calloutVersionOf(rec));
  const flagged = (want: CheckResult[]) => mods.flatMap((m) => m.def.fields.filter((f) => f.kind === 'check' && fieldShown(f, m.key, rec.answers))
    .map((f) => ({ f, a: rec.answers[answerKey(m.key, f.id)], sys: m.system?.label }))
    .filter((x) => x.a?.result && want.includes(x.a.result)));
  const issues = flagged(['issue']);
  const untested = flagged(['not-tested', 'not-accessible']);
  const oc = CALLOUT_OUTCOMES.find((x) => x.v === rec.outcome?.code);
  return (
    <section className="card stack--sm" data-testid="callout-review">
      <div className="kicker">Before the customer signs</div>
      {problems.length > 0 && (
        <div className="cc-need" data-testid="callout-still-required" role="status">
          <div className="cc-sub">Still required</div>
          <ul className="cc-list">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
        </div>
      )}
      {oc && <div className="cc-outcome" data-testid="callout-review-outcome"><b>{oc.label}</b>{rec.outcome?.reason ? ` — ${rec.outcome.reason}` : ''}</div>}
      {calloutDiagrams(brief, rec).map((d) => <ConnectionDiagram key={d.system} d={d} />)}
      {(issues.length > 0 || rec.findings.length > 0) && (
        <div data-testid="callout-review-issues">
          <div className="cc-sub cc-sub--warn">Found</div>
          <ul className="cc-list">
            {issues.map((x, i) => <li key={`i${i}`}>{x.sys ? `${x.sys}: ` : ''}{x.f.label}{x.a?.note ? ` — ${x.a.note}` : ''}</li>)}
            {rec.findings.map((f) => <li key={f.id}>{f.type}{f.where ? ` (${f.where})` : ''}: {f.observation}
              {(f.photos ?? []).length ? ` · ${f.photos!.length} photo${f.photos!.length === 1 ? '' : 's'}` : f.noPhotoWhy ? ` · no photo: ${f.noPhotoWhy}` : ''}</li>)}
          </ul>
        </div>
      )}
      {untested.length > 0 && (
        <div data-testid="callout-review-untested">
          <div className="cc-sub">Not tested or not accessible</div>
          <ul className="cc-list">{untested.map((x, i) => <li key={i}>{x.sys ? `${x.sys}: ` : ''}{x.f.label}{x.a?.note ? ` — ${x.a.note}` : ''}</li>)}</ul>
        </div>
      )}
      <div className="cc-statement" data-testid="callout-statement">{calloutStatement(brief.purpose, rec, brief)}</div>
    </section>
  );
}
