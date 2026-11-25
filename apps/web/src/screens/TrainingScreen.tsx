import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useHeader } from '../state/chromeStore';
import { useAuthStore } from '../state/authStore';
import { ROLE_NAME } from '../components/AccountMenu';
import { TRAINING, TRAINING_GROUPS, TRAINING_STARTS, type Tutorial } from '../training/content';
import { TRAINING_STATUS_LABEL, done, greeting, quizOf, quizProblems, trainingSearch, trainingSummary, type TrainingStatus } from '../training/logic';
import { useTrainingStore } from '../training/store';
import { GuideFace, TrainingBar, TrainingQuiz, useTutorials } from '../training/components';
import { getTrainingTeam, resetTrainingQuiz, saveTrainingQuiz, type TrainingProgressRow, type TrainingQuestion } from '../api/endpoints';
import { WORKFLOW_BAND_IDS, WORKFLOW_BANDS, WORKFLOW_PARTS, workflowReading, workflowSearch, workflowsFor, type Workflow } from '../training/workflows';
import { ApiError } from '../api/client';
import { recordingsFor } from '../training/voice';
import { ClaraAvatar, ClaraRecordingRow } from '../training/ClaraListen';

/* ── Tutorials & training (v97) ──────────────────────────────────────
   The same section as Puriflow Ops: Get started, the Tutorials, Quick
   help (a search, not a chatbot) and Progress — each person's own. For
   Management, the team's progress (read-only), the drivers' and
   technicians' tutorials to read, and the questions of each knowledge
   check to reword. v101: Workflows — the Level 2 manual's jobs, start to
   finish, in its eleven parts (training/workflows.ts). v106: Listen —
   Clara explaining each part, in the office's recordings (training/voice.ts). */
type View = 'start' | 'tutorials' | 'listen' | 'workflows' | 'help' | 'progress' | 'questions';

function StatusPill({ status }: { status: TrainingStatus }) {
  const tone = status === 'completed' || status === 'revisited' ? 'good' : status === 'started' || status === 'in_progress' ? 'busy' : 'dim';
  return <span className={`training-pill training-pill--${tone}`}>{TRAINING_STATUS_LABEL[status]}</span>;
}

export function TrainingScreen() {
  useHeader('Tutorials & training', 'Learn the app');
  const driver = useAuthStore((s) => s.driver);
  const { own, reading, role } = useTutorials();
  const rows = useTrainingStore((s) => s.rows);
  const load = useTrainingStore((s) => s.load);
  const start = useTrainingStore((s) => s.start);
  const [params, setParams] = useSearchParams();
  const isManagement = role === 'management';
  const views: { id: View; label: string }[] = [
    { id: 'start', label: 'Get started' },
    { id: 'tutorials', label: 'Tutorials' },
    { id: 'listen', label: 'Listen' },
    { id: 'workflows', label: 'Workflows' },
    { id: 'help', label: 'Quick help' },
    { id: 'progress', label: 'Progress' },
    ...(isManagement ? [{ id: 'questions' as View, label: 'Questions' }] : [])
  ];
  const asked = params.get('view') as View | null;
  const view: View = views.some((v) => v.id === asked) ? asked! : 'start';
  const setView = (v: View) => setParams(v === 'start' ? {} : { view: v }, { replace: true });
  const [openId, setOpenId] = useState<string | null>(null);
  const [q, setQ] = useState('');

  /* The screen reads progress itself too: it works where the corner droplet is switched off. */
  useEffect(() => { void load(driver?.id ?? null); }, [driver?.id, load]);

  const summary = trainingSummary(rows, own);
  const statusOf = (t: Tutorial): TrainingStatus => rows[t.id]?.status ?? 'not_started';
  const verb = (t: Tutorial) => { const s = statusOf(t); return done(rows[t.id]) ? 'Revisit' : s === 'started' || s === 'in_progress' ? 'Continue' : 'Start'; };
  const go = (t: Tutorial, i = 0) => start(t, i);
  const resume = (t: Tutorial) => go(t, verb(t) === 'Continue' ? Math.min(rows[t.id]?.step ?? 0, t.steps.length - 1) : 0);
  const firstTour = own.find((t) => t.group === 'start') ?? own[0];
  const starts = TRAINING_STARTS.filter((s) => own.some((t) => t.id === s.id));
  const hits = useMemo(() => trainingSearch(q, [...own, ...reading]), [q, own, reading]);
  /* v101: the workflows this person does, and (Management) the team's. */
  const myFlows = useMemo(() => workflowsFor(role), [role]);
  const teamFlows = useMemo(() => workflowReading(role), [role]);
  const flowHits = useMemo(() => workflowSearch(q, [...myFlows, ...teamFlows]).slice(0, 4), [q, myFlows, teamFlows]);
  const [openFlow, setOpenFlow] = useState<string | null>(null);
  /* v106: Clara's recordings for this person; Management hears the team's. */
  const heard = useMemo(() => recordingsFor(role), [role]);
  const welcome = heard.own[0];
  const showFlow = (id: string) => { setOpenFlow(id); setView('workflows'); };
  /* v109: the workflow open now (the first, until another is chosen), and going to one. */
  const openNow = openFlow === null ? (myFlows[0]?.id ?? null) : openFlow || null;
  const goFlow = (id: string) => {
    setOpenFlow(id);
    setTimeout(() => document.querySelector(`[data-workflow="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  };
  const toList = () => document.querySelector('[data-testid="workflow-contents"]')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  useEffect(() => {
    if (view === 'workflows' && openFlow) {
      requestAnimationFrame(() => document.querySelector(`[data-workflow="${openFlow}"]`)?.scrollIntoView({ block: 'start' }));
    }
  }, [view, openFlow]);

  return (
    <div className="screen training-screen" data-testid="training-screen">
      <div className="card row" style={{ gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
        <GuideFace look="hero" size={84} />
        <div style={{ flex: '1 1 220px', minWidth: 0 }}>
          <div className="training-title">{greeting(driver?.name)} Learn a part of the app in a few minutes.</div>
          <div style={{ marginTop: 8, maxWidth: 420 }}><TrainingBar value={summary.percent} label="Overall progress" /></div>
          <div className="muted-text" style={{ marginTop: 4 }} data-testid="training-summary">
            {summary.done} of {summary.total} tutorials completed · {summary.percent}% of the steps
          </div>
        </div>
      </div>

      <div className="training-views" role="tablist" aria-label="Training">
        {views.map((v) => (
          <button key={v.id} type="button" role="tab" aria-selected={view === v.id} className={`training-view${view === v.id ? ' training-view--on' : ''}`}
            onClick={() => setView(v.id)} data-testid={`training-view-${v.id}`}>{v.label}</button>
        ))}
      </div>

      {view === 'start' && (
        <div className="stack" data-testid="training-start">
          {welcome && (
            <div className="stack--sm" data-testid="training-clara-welcome">
              <div className="kicker">Clara explains</div>
              <ClaraRecordingRow rec={welcome} />
            </div>
          )}
          {firstTour && (
            <div className="card row" style={{ gap: 14, alignItems: 'center', flexWrap: 'wrap' }} data-testid="training-start-card">
              <GuideFace look={firstTour.scene} size={84} />
              <div style={{ flex: '1 1 200px', minWidth: 0 }}>
                <div className="training-title">{firstTour.title}</div>
                <div className="muted-text" style={{ marginTop: 3 }}>{firstTour.blurb} About {firstTour.minutes} minutes.</div>
              </div>
              <button className="btn btn-primary" data-testid="training-start-tour" onClick={() => resume(firstTour)}>{verb(firstTour)} the tour</button>
            </div>
          )}
          {starts.length > 0 && (
            <>
              <div className="kicker">Choose your starting point</div>
              <div className="training-starts" data-testid="training-starts">
                {starts.map((s) => {
                  const t = own.find((x) => x.id === s.id)!;
                  return (
                    <button key={s.id} type="button" className="card training-start" data-testid={`training-start-${s.id}`} onClick={() => resume(t)}>
                      <GuideFace look={t.scene} size={60} />
                      <span style={{ display: 'grid', gap: 3, minWidth: 0, textAlign: 'left' }}>
                        <span className="training-title" style={{ fontSize: 15 }}>{s.label}</span>
                        <span className="muted-text">{s.sub}</span>
                        <span><StatusPill status={statusOf(t)} /></span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {view === 'tutorials' && (
        <div className="stack" data-testid="training-list">
          {TRAINING_GROUPS.map((g) => {
            const list = own.filter((t) => t.group === g.id);
            if (!list.length) return null;
            return (
              <div key={g.id} className="stack--sm">
                <div className="kicker">{g.label}</div>
                {list.map((t) => (
                  <TutorialCard key={t.id} t={t} open={openId === t.id} onToggle={() => setOpenId(openId === t.id ? null : t.id)}
                    status={statusOf(t)} score={rows[t.id]?.score ?? null} verb={verb(t)} onGo={() => resume(t)} onStep={(i) => go(t, i)} />
                ))}
              </div>
            );
          })}
          {reading.length > 0 && (
            <div className="stack--sm" data-testid="training-reading">
              <div className="kicker">What the team does</div>
              {reading.map((t) => (
                <TutorialCard key={t.id} t={t} open={openId === t.id} onToggle={() => setOpenId(openId === t.id ? null : t.id)}
                  verb="Read" onGo={() => start(t, 0, true)} onStep={(i) => start(t, i, true)} forWho={t.roles.map((r) => ROLE_NAME[r] ?? r).join(' & ')} />
              ))}
            </div>
          )}
        </div>
      )}

      {view === 'listen' && (
        <div className="stack" data-testid="training-listen">
          <div className="card row" style={{ gap: 12, alignItems: 'center' }}>
            <ClaraAvatar size={56} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="training-title">Clara explains it</div>
            </div>
          </div>
          {heard.own.map((r) => <ClaraRecordingRow key={r.key} rec={r} />)}
          {heard.team.length > 0 && (
            <div className="stack--sm" data-testid="training-listen-team">
              <div className="kicker">What the team hears</div>
              {heard.team.map((r) => <ClaraRecordingRow key={r.key} rec={r} forWho={ROLE_NAME[r.role] ?? r.role} />)}
            </div>
          )}
        </div>
      )}

      {view === 'workflows' && (
        <div className="stack" data-testid="training-workflows">
          <div className="card row" style={{ gap: 12, alignItems: 'center' }}>
            <GuideFace look="thinking" size={56} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="flow-eyebrow">Level 2 · Workflows</div>
              <div className="training-title">Your work, start to finish</div>
            </div>
          </div>
          <FlowContents groups={[{ label: null, list: myFlows }, { label: 'What the team does', list: teamFlows }]} openId={openNow} onGo={goFlow} />
          {myFlows.map((w, i) => (
            <WorkflowCard key={w.id} w={w} n={i + 1} total={myFlows.length} open={openNow === w.id}
              onToggle={() => setOpenFlow(openNow === w.id ? '' : w.id)} nextFlow={myFlows[i + 1] ?? null} onGo={goFlow} onList={toList} />
          ))}
          {teamFlows.length > 0 && (
            <div className="stack--sm" data-testid="training-workflows-team">
              <div className="flow-group-title">What the team does</div>
              {teamFlows.map((w, i) => (
                <WorkflowCard key={w.id} w={w} n={i + 1} total={teamFlows.length} open={openNow === w.id}
                  onToggle={() => setOpenFlow(openNow === w.id ? '' : w.id)} forWho={w.roles.map((r) => ROLE_NAME[r] ?? r).join(' & ')}
                  nextFlow={teamFlows[i + 1] ?? null} onGo={goFlow} onList={toList} />
              ))}
            </div>
          )}
        </div>
      )}

      {view === 'help' && (
        <div className="card stack--sm" data-testid="training-help">
          <div className="row" style={{ gap: 12, alignItems: 'center' }}>
            <GuideFace look="pointing" size={56} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="training-title">Quick help</div>
            </div>
          </div>
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Try: load, signature, gate, cash" aria-label="Search the help" data-testid="help-search-box" />
          <div className="stack--sm" data-testid="help-results">
            {q.trim() !== '' && !hits.length && !flowHits.length && <div className="muted-text">Nothing matches those words. Try one word, or open a tutorial from the list.</div>}
            {flowHits.map((w) => (
              <button key={`w-${w.id}`} type="button" className="help-topic" data-testid="help-hit-workflow" onClick={() => showFlow(w.id)}>
                <GuideFace look="thinking" size={34} />
                <span style={{ display: 'grid', textAlign: 'left' }}>
                  <span style={{ font: '600 14px/1.35 Inter', color: 'var(--pf-ink)' }}>{w.title}</span>
                  <span className="muted-text">Workflow, start to finish</span>
                </span>
              </button>
            ))}
            {hits.map((h) => (
              <button key={h.id} type="button" className="help-topic" data-testid="help-hit"
                onClick={() => start(h.tutorial, h.index, !own.some((t) => t.id === h.tutorial.id))}>
                <GuideFace look={h.tutorial.steps[h.index]?.scene ?? h.tutorial.scene} size={34} />
                <span style={{ display: 'grid', textAlign: 'left' }}>
                  <span style={{ font: '600 14px/1.35 Inter', color: 'var(--pf-ink)' }}>{h.title}</span>
                  <span className="muted-text">{h.tutorial.title}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {view === 'progress' && (
        <div className="stack" data-testid="training-progress">
          <div className="card stack--sm">
            <div className="row" style={{ gap: 12, alignItems: 'center' }}>
              <GuideFace look={summary.percent === 100 ? 'awesome' : summary.percent > 0 ? 'making-progress' : 'keep-going'} size={64} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="training-title">{summary.percent === 100 ? 'Every tutorial done.' : summary.percent > 0 ? 'Making progress.' : 'Small steps make a big difference.'}</div>
                <div className="muted-text">
                  {summary.stepsDone} of {summary.steps} steps · {summary.done} of {summary.total} tutorials completed{summary.started ? ` · ${summary.started} in progress` : ''}
                </div>
              </div>
            </div>
            {own.map((t) => {
              const r = rows[t.id];
              const at = r ? (done(r) ? t.steps.length : Math.min(r.step || 0, t.steps.length)) : 0;
              return (
                <div key={t.id} className="training-row" data-progress-row={t.id}>
                  <span style={{ flex: 1, minWidth: 0, font: '500 14px/1.35 Inter', color: 'var(--pf-ink)' }}>{t.title}</span>
                  <span className="muted-text">{at} of {t.steps.length}{r?.score !== null && r?.score !== undefined ? ` · ${r.score}%` : ''}</span>
                  <StatusPill status={r?.status ?? 'not_started'} />
                </div>
              );
            })}
          </div>
          {isManagement && <TeamProgress />}
        </div>
      )}

      {view === 'questions' && isManagement && <QuestionsEditor />}
    </div>
  );
}

function TutorialCard({ t, open, onToggle, status, score, verb, onGo, onStep, forWho }: {
  t: Tutorial; open: boolean; onToggle: () => void; status?: TrainingStatus; score?: number | null; verb: string;
  onGo: () => void; onStep: (i: number) => void; forWho?: string;
}) {
  return (
    <div className="card" data-testid={`tutorial-${t.id}`} data-status={status ?? 'reading'}>
      <div className="row" style={{ gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <GuideFace look={t.scene} size={52} testid={`tutorial-scene-${t.id}`} />
        <button type="button" className="training-card-head" onClick={onToggle} aria-expanded={open}>
          <span className="training-title" style={{ fontSize: 15 }}>{open ? '▾' : '▸'} {t.title}</span>
          <span className="muted-text">{forWho ? `${forWho} · ` : ''}{t.steps.length} steps · {t.minutes} min</span>
          <span className="muted-text">{t.blurb}</span>
        </button>
        {status && <StatusPill status={status} />}
        {score !== null && score !== undefined && <span className="training-pill training-pill--score">{score}%</span>}
        <button className="btn btn-primary training-go" data-testid={`tutorial-go-${t.id}`} onClick={onGo}>{verb}</button>
      </div>
      {open && (
        <ol className="training-steps" data-testid="tutorial-steps">
          {t.steps.map((s, i) => (
            <li key={s.id}>
              <div className="row" style={{ gap: 12, alignItems: 'flex-start' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <button type="button" className="training-step-title" onClick={() => onStep(i)}>{s.title}</button>
                  <div className="training-text" style={{ fontSize: 13.5 }}>{s.body}</div>
                  {s.tip && <div className="training-text" style={{ fontSize: 13.5, color: 'var(--pf-amber-ink)' }}>Watch out: {s.tip}</div>}
                </div>
                {s.scene && <GuideFace look={s.scene} size={84} testid="tutorial-step-scene" />}
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/* v101: one workflow — the eleven parts in five bands, [[a label]] drawn as a control. */
function FlowText({ text }: { text: string }) {
  const bits = String(text ?? '').split(/\[\[([^\]]+)\]\]/g);
  return <>{bits.map((b, i) => (i % 2 ? <span key={i} className="flow-chip" data-ui-label={b}>{b}</span> : <span key={i}>{b}</span>))}</>;
}
/* v109 (the owner, 7 October: Level 2 "must be easy to follow and to
   navigate"): the list of this section's workflows, numbered, the one open
   marked; a press opens it and goes to it. */
function FlowContents({ groups, openId, onGo }: { groups: { label: string | null; list: Workflow[] }[]; openId: string | null; onGo: (id: string) => void }) {
  const shown = groups.filter((g) => g.list.length);
  if (!shown.length) return null;
  return (
    <nav className="card flow-contents" aria-label="The workflows in this section" data-testid="workflow-contents">
      <div className="flow-contents__title">In this section</div>
      {shown.map((g) => (
        <div key={g.label ?? 'own'}>
          {g.label && <div className="flow-contents__group">{g.label}</div>}
          <ol className="flow-contents__list">
            {g.list.map((w) => (
              <li key={w.id}>
                <button type="button" className={`flow-contents__item${openId === w.id ? ' flow-contents__item--on' : ''}`}
                  aria-current={openId === w.id ? 'true' : undefined} onClick={() => onGo(w.id)} data-testid={`workflow-contents-${w.id}`}>{w.title}</button>
              </li>
            ))}
          </ol>
        </div>
      ))}
    </nav>
  );
}
/* One workflow, as one job read top to bottom: its number and title; a row
   of buttons to each section; the five sections numbered, each a panel of
   its own (a section of one part shows it under the section's heading, not
   under a second heading); each "choice — why" as a line of a list, so the
   choice never reads as a heading; the check; then the next workflow. The
   text is the same, word for word. */
function WorkflowCard({ w, n, total, open, onToggle, forWho, nextFlow, onGo, onList }: {
  w: Workflow; n: number; total: number; open: boolean; onToggle: () => void; forWho?: string;
  nextFlow?: Workflow | null; onGo: (id: string) => void; onList: () => void;
}) {
  const label = Object.fromEntries(WORKFLOW_PARTS) as Record<string, string>;
  const [checked, setChecked] = useState<number | null>(null);
  const anchor = (b: string) => `flow-${w.id}-${b}`;
  const jump = (b: string) => document.getElementById(anchor(b))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const part = (k: keyof Workflow) => {
    const v = w[k];
    if (k === 'steps') return <ol className="flow-list flow-list--steps">{(v as string[]).map((x, i) => <li key={i}><FlowText text={x} /></li>)}</ol>;
    if (Array.isArray(v) && Array.isArray(v[0])) {
      return <ul className="flow-list flow-pairs">{(v as [string, string][]).map(([a, b], i) => (
        <li key={i} className="flow-pair"><span className="flow-pair__a"><FlowText text={a} /></span><span className="flow-pair__sep"> — </span><FlowText text={b} /></li>))}</ul>;
    }
    if (Array.isArray(v)) return <ul className={`flow-list${k === 'watch' ? ' flow-list--watch' : ''}`}>{(v as string[]).map((x, i) => <li key={i}><FlowText text={x} /></li>)}</ul>;
    if (k === 'next') return <div className="flow-next"><span aria-hidden="true">→</span><span><FlowText text={String(v)} /></span></div>;
    return <div className="flow-text"><FlowText text={String(v)} /></div>;
  };
  return (
    <section className="card flow-card" data-testid="workflow" data-workflow={w.id} aria-labelledby={anchor('title')}>
      <button type="button" className="training-card-head" onClick={onToggle} aria-expanded={open} data-testid="workflow-toggle">
        <span className="flow-eyebrow">{forWho ? `${forWho} · ` : ''}Workflow {n} of {total}</span>
        <span className="training-title flow-title" id={anchor('title')}><span aria-hidden="true">{open ? '▾' : '▸'}</span> {w.title}</span>
        <span className="muted-text">{w.steps.length} steps · {open ? 'press the title to close' : 'press to read it'}</span>
      </button>
      {open && (
        <div className="flow-body">
          <nav className="flow-jump" aria-label={`Go to a section of ${w.title}`} data-testid="workflow-jump">
            {WORKFLOW_BANDS.map(([band], i) => (
              <button key={band} type="button" className="flow-jump__chip" onClick={() => jump(WORKFLOW_BAND_IDS[i])}>
                <span className="flow-jump__num" aria-hidden="true">{i + 1}</span>{band}
              </button>
            ))}
            <button type="button" className="flow-jump__chip" onClick={() => jump('check')}><span className="flow-jump__num" aria-hidden="true">✓</span>Check</button>
          </nav>
          {WORKFLOW_BANDS.map(([band, keys], i) => (
            <div key={band} id={anchor(WORKFLOW_BAND_IDS[i])} className={`flow-band flow-band--${WORKFLOW_BAND_IDS[i]}`} data-band={band}>
              <h3 className="flow-band__title"><span className="flow-band__num" aria-hidden="true">{i + 1}</span>{band}</h3>
              {keys.map((k) => (
                <div key={String(k)} className="flow-part" data-part={String(k)}>
                  {keys.length > 1 && <h4 className="flow-part__label">{label[String(k)]}</h4>}
                  {part(k)}
                </div>
              ))}
            </div>
          ))}
          {/* The check of understanding, as every tutorial has (the addendum: quizzes in both levels). */}
          <div id={anchor('check')} className="flow-band flow-band--check" data-band="Check your understanding" data-testid="workflow-check">
            <h3 className="flow-band__title"><span className="flow-band__num" aria-hidden="true">✓</span>Check your understanding</h3>
            {checked === null
              ? <TrainingQuiz questions={w.check} onDone={(score) => setChecked(score)} />
              : <div className="muted-text" data-testid="workflow-check-done">{checked}% — {checked === 100 ? 'well done.' : 'read the sections above again, then try once more.'}{' '}
                  <button type="button" className="training-link" onClick={() => setChecked(null)}>Try again</button></div>}
          </div>
          <div className="flow-nav" data-testid="workflow-nav">
            {nextFlow && (
              <button type="button" className="btn btn-outline-brand flow-nav__next" onClick={() => onGo(nextFlow.id)} data-testid="workflow-next">
                <span className="flow-nav__label">Next workflow</span>
                <span className="flow-nav__title">{nextFlow.title} →</span>
              </button>
            )}
            <button type="button" className="training-link" onClick={onList} data-testid="workflow-to-list">↑ Back to the list of workflows</button>
          </div>
        </div>
      )}
    </section>
  );
}

/* Who has finished what. Read-only: progress is each person's own. */
function TeamProgress() {
  const [team, setTeam] = useState<{ id: string; name: string; role: string; progress: TrainingProgressRow[] }[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    getTrainingTeam().then((r) => setTeam(r.team)).catch((e) => { setErr(e instanceof ApiError ? e.message : 'Could not load the team.'); setTeam([]); });
  }, []);
  return (
    <div className="card stack--sm" data-testid="training-team">
      <div className="kicker">The team</div>
      {!team && <div className="muted-text">Loading…</div>}
      {err && <div className="muted-text" style={{ color: 'var(--pf-red-ink)' }}>{err}</div>}
      {team && team.map((p) => {
        const theirs = TRAINING.filter((t) => t.roles.includes(p.role as Tutorial['roles'][number]));
        const finished = p.progress.filter((x) => (x.status === 'completed' || x.status === 'revisited') && theirs.some((t) => t.id === x.topic)).length;
        const last = p.progress[0];
        return (
          <div key={p.id} className="training-row" data-team-row={p.name}>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: 'block', font: '600 14px/1.35 Inter', color: 'var(--pf-ink)' }}>{p.name}</span>
              <span className="muted-text">{ROLE_NAME[p.role] ?? p.role}</span>
            </span>
            <span className="muted-text" style={{ textAlign: 'right' }}>
              {finished} of {theirs.length} done<br />
              {last ? `${new Date(last.updatedAt).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' })} · ${TRAINING_STATUS_LABEL[last.status]}` : 'Not started'}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/* Management rewords a knowledge check; Reset brings the app's own back. */
function QuestionsEditor() {
  const quizzes = useTrainingStore((s) => s.quizzes);
  const loadQuizzes = useTrainingStore((s) => s.loadQuizzes);
  const [pick, setPick] = useState(TRAINING[0]!.id);
  const t = TRAINING.find((x) => x.id === pick) ?? TRAINING[0]!;
  const [draft, setDraft] = useState<TrainingQuestion[]>(() => structuredClone(quizOf(t, quizzes)));
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { setDraft(structuredClone(quizOf(t, quizzes))); setMsg(''); }, [pick, quizzes]); // eslint-disable-line react-hooks/exhaustive-deps
  const setQ = (i: number, patch: Partial<TrainingQuestion>) => setDraft((d) => d.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const problem = quizProblems(draft);
  const save = async () => {
    if (problem) return;
    setBusy(true); setMsg('');
    try { await saveTrainingQuiz(t.id, draft); await loadQuizzes(); setMsg('Questions saved.'); }
    catch (e) { setMsg(e instanceof ApiError ? e.message : 'Could not save. Try again.'); }
    finally { setBusy(false); }
  };
  const reset = async () => {
    setBusy(true); setMsg('');
    try { await resetTrainingQuiz(t.id); await loadQuizzes(); setDraft(structuredClone(t.quiz)); setMsg('The app’s own questions are back.'); }
    catch (e) { setMsg(e instanceof ApiError ? e.message : 'Could not reset. Try again.'); }
    finally { setBusy(false); }
  };
  return (
    <div className="card stack--sm" data-testid="training-questions">
      <label className="field">
        <span className="kicker">Tutorial</span>
        <select className="input" value={pick} onChange={(e) => setPick(e.target.value)} data-testid="questions-pick">
          {TRAINING.map((x) => <option key={x.id} value={x.id}>{x.title}{quizzes[x.id] ? ' · edited' : ''}</option>)}
        </select>
      </label>
      {draft.map((qq, i) => (
        <div key={i} className="training-q" data-testid={`question-${i}`}>
          <label className="field">
            <span className="kicker">Question {i + 1}</span>
            <input className="input" value={qq.q} aria-label={`Question ${i + 1}`} onChange={(e) => setQ(i, { q: e.target.value })} />
          </label>
          {qq.options.map((o, k) => (
            <div key={k} className="row" style={{ gap: 8, alignItems: 'center' }}>
              <input type="radio" name={`right-${i}`} checked={qq.answer === k} onChange={() => setQ(i, { answer: k })} aria-label={`Answer ${k + 1} is right`} />
              <input className="input" style={{ flex: 1 }} value={o} aria-label={`Answer ${k + 1}`} onChange={(e) => setQ(i, { options: qq.options.map((x, j) => (j === k ? e.target.value : x)) })} />
              {qq.options.length > 2 && (
                <button type="button" className="btn btn-secondary" style={{ width: 52 }} aria-label={`Remove answer ${k + 1}`}
                  onClick={() => setQ(i, { options: qq.options.filter((_, j) => j !== k), answer: Math.min(qq.answer, qq.options.length - 2) })}>×</button>
              )}
            </div>
          ))}
          {qq.options.length < 5 && <button type="button" className="training-link" onClick={() => setQ(i, { options: [...qq.options, ''] })}>+ Add an answer</button>}
          <label className="field">
            <span className="kicker">Why (shown after they answer)</span>
            <input className="input" value={qq.why} aria-label="Why" onChange={(e) => setQ(i, { why: e.target.value })} />
          </label>
          {draft.length > 1 && <button type="button" className="training-link" onClick={() => setDraft((d) => d.filter((_, k) => k !== i))}>Remove this question</button>}
        </div>
      ))}
      {draft.length < 8 && (
        <button type="button" className="training-link" onClick={() => setDraft((d) => [...d, { q: '', options: ['', ''], answer: 0, why: '' }])}>+ Add a question</button>
      )}
      {problem && <div className="muted-text" style={{ color: 'var(--pf-amber-ink)' }} data-testid="questions-problem">{problem}</div>}
      {msg && <div className="muted-text" role="status" data-testid="questions-msg">{msg}</div>}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button className="btn btn-primary" disabled={!!problem || busy} onClick={save} data-testid="questions-save">Save questions</button>
        {quizzes[t.id] && <button className="btn btn-secondary" disabled={busy} onClick={reset} data-testid="questions-reset">Reset to the app’s own</button>}
      </div>
    </div>
  );
}
