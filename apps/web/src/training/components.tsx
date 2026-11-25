/* The guide on the phone (v97, v98): the droplet, the tour over the real
   screens, the knowledge check, the welcome at the first sign-in, and
   Help me. v98 (the office, 1 October): Help me is a button in the header
   that opens a panel at the right, so nothing floats over a screen's own
   buttons; on a laptop the tour runs in that same panel with the screen
   moved over beside it, on a phone its card sits at the foot (or the
   top) of the screen. Nothing the guide shows closes on a tap outside it
   or on Escape: only its own buttons close it. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../state/authStore';
import { GUIDE_SCENES, guideHasGround, guideSrc, type Tutorial } from './content';
import { greeting, helpTopicsFor, quizOf, readingFor, trainingSearch, tutorialsFor, type ProgressRow } from './logic';
import { trainingUiWanted, useTrainingStore } from './store';
import { CLARA_LIVE_LINES } from '@puriflow/shared';
import { liveLineSrc } from './voice';
import { useAppStore } from '../state/appStore';
import type { TrainingQuestion } from '../api/endpoints';
import { CLARA_LOOKS, Icon, LOOK_ICONS } from './icons';
import { ClaraAvatar } from './ClaraListen';
import { useBackLayer } from '../hooks/useBackLayer';

/* ── The droplet ────────────────────────────────────────────────────
   A scene says what it shows (it carries part of the lesson); a pose is
   decoration, hidden from a screen reader. v98: a pose is the droplet
   alone, cut out, with nothing behind it; a scene (and the three poses
   that show the road or the van) keeps its own picture. */
/* v140 (the owner, 19 October): the droplet only on Help me (`mascot`); everywhere else Clara's own picture
   (the welcome, the hellos) or the step's icon, which is decoration: the step's words carry the lesson. */
export function GuideFace({ look, size = 72, bob = false, testid, className, mascot = false, face }: {
  look: string; size?: number; bob?: boolean; testid?: string; className?: string; mascot?: boolean; face?: 'light' | 'dark' }) {
  if (!mascot) {
    const extra = `${bob ? ' guide-face--bob' : ''}${className ? ` ${className}` : ''}`;
    if (CLARA_LOOKS.includes(look)) {
      return (
        <span className={`guide-clara${extra}`} data-testid={testid} data-look={look} data-kind="clara" aria-hidden="true">
          <ClaraAvatar size={size} face={face} />
        </span>
      );
    }
    const [name, tone = 'brand'] = LOOK_ICONS[look] ?? ['drop'];
    return (
      <span className={`guide-icon guide-icon--${tone}${extra}`} data-testid={testid} data-look={look} data-kind="icon" aria-hidden="true"
        style={{ width: size, height: size, borderRadius: Math.round(size * 0.28) }}>
        <Icon name={name} size={Math.round(size * 0.5)} stroke={size >= 60 ? 1.8 : 2} />
      </span>
    );
  }
  const said = GUIDE_SCENES[look];
  const ground = guideHasGround(look);
  return (
    <img
      src={guideSrc(look)}
      alt={said ?? ''}
      aria-hidden={said ? undefined : true}
      width={size}
      height={size}
      draggable={false}
      /* v114 (TUT-03): fetched at once — lazy pictures arrived after their slide. */
      decoding="async"
      data-testid={testid}
      data-look={look}
      data-ground={ground ? 'picture' : 'none'}
      className={`guide-face ${ground ? 'guide-face--tile' : 'guide-face--cut'}${bob ? ' guide-face--bob' : ''}${className ? ` ${className}` : ''}`}
      /* v135 (the pre-launch brief, §1): the corners rounded less — at 22% they trimmed the picture's own corners,
         where the droplet's cap and hands often are. */
      style={{ width: size, height: size, borderRadius: ground ? Math.round(size * 0.1) : 0 }}
    />
  );
}

/* The water-level bar: "x of y", "% complete". */
export function TrainingBar({ value, label }: { value: number; label?: string }) {
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div className="training-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={label ?? 'Progress'} data-testid="training-bar" data-percent={pct}>
      <div className="training-bar__fill" style={{ width: `${pct}%` }} />
    </div>
  );
}

/* The tutorials this person may take, and those they may read besides. */
export function useTutorials() {
  const role = useAuthStore((s) => s.driver?.role);
  return useMemo(() => ({ own: tutorialsFor(role), reading: readingFor(role), role }), [role]);
}

/* ── The knowledge check ─────────────────────────────────────────── */
export function TrainingQuiz({ questions, onDone }: { questions: TrainingQuestion[]; onDone: (score: number) => void }) {
  const [at, setAt] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [right, setRight] = useState(0);
  if (at >= questions.length) {
    const score = Math.round((right / questions.length) * 100);
    return (
      <div className="quiz-done" data-testid="quiz-done">
        <GuideFace look={score === 100 ? 'cool' : score >= 50 ? 'making-progress' : 'keep-going'} size={84} testid="quiz-face" />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="training-title">{score === 100 ? 'All of them right.' : `${right} of ${questions.length} right.`}</div>
          <div className="training-text">{score === 100 ? 'You know this part of the app.' : 'Have another look at the steps you missed. The tutorial is here whenever you want it.'}</div>
          <button className="btn btn-primary" style={{ marginTop: 10 }} data-testid="quiz-finish" onClick={() => onDone(score)}>Finish</button>
        </div>
      </div>
    );
  }
  const q = questions[at]!;
  const answered = picked !== null;
  const correct = answered && picked === q.answer;
  return (
    <div data-testid="quiz" data-question={at}>
      <div className="row" style={{ gap: 12, alignItems: 'flex-start' }}>
        <GuideFace look={!answered ? 'thinking' : correct ? 'correct' : 'not-quite'} size={64} testid="quiz-face" />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="kicker">Knowledge check · {at + 1} of {questions.length}</div>
          <div className="training-title" style={{ marginTop: 4 }}>{q.q}</div>
        </div>
      </div>
      <div className="quiz-options" role="radiogroup" aria-label="Your answer">
        {q.options.map((o, i) => {
          const isPick = picked === i;
          const isAnswer = answered && i === q.answer;
          return (
            <button
              key={i}
              type="button"
              role="radio"
              aria-checked={isPick}
              disabled={answered}
              data-testid={`quiz-option-${i}`}
              className={`quiz-option${isAnswer ? ' quiz-option--right' : isPick ? ' quiz-option--wrong' : ''}`}
              onClick={() => { setPicked(i); if (i === q.answer) setRight((r) => r + 1); }}
            >
              <span style={{ flex: 1 }}>{o}</span>
              {isAnswer && <span className="quiz-mark quiz-mark--right" data-testid="quiz-mark-right"><Icon name="check" size={18} stroke={2.6} /></span>}
              {isPick && !isAnswer && <span className="quiz-mark quiz-mark--wrong"><Icon name="x" size={18} stroke={2.6} /></span>}
            </button>
          );
        })}
      </div>
      {answered && (
        <div role="status" className={`quiz-feedback${correct ? ' quiz-feedback--right' : ''}`} data-testid="quiz-feedback" data-correct={correct ? 'true' : 'false'}>
          <div className="quiz-feedback__head" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Icon name={correct ? 'done' : 'alert'} size={18} />{correct ? 'Correct!' : 'Not quite.'}
          </div>
          <div className="training-text">{q.why}</div>
          <button className="btn btn-primary" style={{ marginTop: 8 }} data-testid="quiz-next" onClick={() => { setAt(at + 1); setPicked(null); }}>
            {at + 1 < questions.length ? 'Next question' : 'See my score'}
          </button>
        </div>
      )}
    </div>
  );
}

/* ── Finding a control on the screen ────────────────────────────────
   "nav:/run-sheet" (the menu), "testid:duty-toggle", "css:.bottom-nav". */
export function anchorEl(anchor?: string): HTMLElement | null {
  if (!anchor) return null;
  const at = anchor.indexOf(':');
  const kind = anchor.slice(0, at);
  const value = anchor.slice(at + 1);
  try {
    if (kind === 'nav') return document.querySelector<HTMLElement>(`[data-nav="${value}"]`);
    if (kind === 'testid') return document.querySelector<HTMLElement>(`[data-testid="${value}"]`);
    if (kind === 'css') return document.querySelector<HTMLElement>(value);
  } catch {
    return null;
  }
  return null;
}
if (typeof window !== 'undefined') (window as unknown as { __pfTrainingAnchor?: typeof anchorEl }).__pfTrainingAnchor = anchorEl;

interface Box { left: number; top: number; width: number; height: number }

/* ── The panel at the right (v98) ─────────────────────────────────────
   Wide enough (a laptop, a monitor, a tablet on its side), the panel
   stands beside the screen and the screen moves over to make room, so
   nothing the panel teaches is ever under it. Narrower, it covers the
   screen from the right. */
const DOCK_MIN = 900;
function useWide(): boolean {
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.innerWidth >= DOCK_MIN);
  useEffect(() => {
    const on = () => setWide(window.innerWidth >= DOCK_MIN);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return wide;
}
function useDock(open: boolean, wide: boolean) {
  useEffect(() => {
    const root = document.documentElement;
    if (open && wide) root.classList.add('pf-docked');
    else root.classList.remove('pf-docked');
    return () => root.classList.remove('pf-docked');
  }, [open, wide]);
}

/* ── The tour ────────────────────────────────────────────────────────
   One step at a time over the live screen: the control the step is
   about is lit and everything else dimmed; the step's picture, its
   words, the step count and the water-level bar sit in the panel at the
   right (a laptop) or in a card at the foot or the top (a phone). A step
   whose control is not on this screen (a customer's stop, a job card)
   shows its picture and words alone. While a tour is open the screen
   under it takes no taps: the tour closes by its own ×, Skip for now or
   Finish, never by a tap beside it or by Escape. */
export function TrainingTour() {
  const tour = useTrainingStore((s) => s.tour);
  const quizzes = useTrainingStore((s) => s.quizzes);
  const setIndex = useTrainingStore((s) => s.setIndex);
  const close = useTrainingStore((s) => s.close);
  const finish = useTrainingStore((s) => s.finish);
  const { own, reading, role } = useTutorials();
  const navigate = useNavigate();
  const location = useLocation();
  const wide = useWide();
  const [rect, setRect] = useState<Box | null>(null);
  const [quiz, setQuiz] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const t: Tutorial | undefined = tour ? [...own, ...reading].find((x) => x.id === tour.tutorialId) : undefined;
  const index = tour?.index ?? 0;
  const step = t?.steps[index];
  const total = t?.steps.length ?? 0;
  const walks = !!t && !!role && t.roles.includes(role) && !tour?.reading;
  useDock(!!tour && !!t, wide);

  useEffect(() => { setQuiz(false); }, [tour?.tutorialId]);
  /* Go to the step's screen (only one of this person's own), then find its control. */
  useEffect(() => {
    if (!step) return undefined;
    if (walks && step.where?.path && location.pathname !== step.where.path) navigate(step.where.path);
    let alive = true;
    let tries = 0;
    setRect(null);
    const measure = () => {
      if (!alive) return;
      const el = walks || !step.where ? anchorEl(step.anchor) : null;
      if (!el) {
        if (step.anchor && tries++ < 8) setTimeout(measure, 250);
        else setRect(null);
        return;
      }
      const r0 = el.getBoundingClientRect();
      if (r0.top < 60 || r0.bottom > window.innerHeight - 60) el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect();
      if (!r.width && !r.height) { setRect(null); return; }
      setRect({ left: r.left, top: r.top, width: r.width, height: r.height });
    };
    /* Measured again once the screen has moved over for the panel. */
    const first = setTimeout(measure, 320);
    const settled = setTimeout(measure, 700);
    const again = () => measure();
    window.addEventListener('resize', again);
    return () => { alive = false; clearTimeout(first); clearTimeout(settled); window.removeEventListener('resize', again); };
  }, [index, step?.id, tour?.tutorialId, wide]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { cardRef.current?.focus(); }, [index, quiz, tour?.tutorialId]);
  if (!tour || !t || !step) return null;

  const questions = quizOf(t, quizzes);
  const next = () => {
    if (index + 1 < total) { setIndex(index + 1); return; }
    if (questions.length) { setQuiz(true); setRect(null); return; }
    finish(t, null);
  };
  const pct = Math.round(((index + (quiz ? 1 : 0)) / total) * 100);
  const pad = 6;
  const picture = step.scene ?? (step.tip ? 'tip' : index === 0 ? t.look : 'pointing');
  const label = `${t.title}: step ${index + 1} of ${total}`;

  /* v140: Clara's small picture beside her words; the step's icon above them. */
  const words = (
    <>
      <div className="training-said" style={{ marginTop: 10 }}>
        <ClaraAvatar size={28} />
        <div className="training-text" data-testid="training-step-body">{step.body}</div>
      </div>
      {step.tip && <div className="training-tip"><strong>Watch out. </strong>{step.tip}</div>}
      {tour.reading && <div className="muted-text" style={{ marginTop: 8 }}>Reading only: this is what the team sees.</div>}
    </>
  );
  const controls = (
    <>
      <div style={{ marginTop: 12 }}><TrainingBar value={pct} label={`${pct}% of ${t.title}`} /></div>
      <div className="row" style={{ gap: 8, marginTop: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <button className="btn btn-secondary training-nav-btn" onClick={() => index > 0 && setIndex(index - 1)} disabled={index === 0} data-testid="training-back">Back</button>
        <button className="btn btn-primary training-nav-btn" onClick={next} data-testid="training-next">
          {index + 1 < total ? 'Next' : questions.length ? 'Knowledge check' : 'Finish'}
        </button>
        <span style={{ flex: 1 }} />
        <button type="button" className="training-link" onClick={close} data-testid="training-skip">Skip for now</button>
      </div>
    </>
  );
  const quizBody = <div style={{ marginTop: 8 }}><TrainingQuiz questions={questions} onDone={(score) => finish(t, score)} /></div>;

  let card: React.ReactElement;
  if (wide) {
    /* The panel at the right: picture on top, the words, the buttons at the foot. */
    card = (
      <aside ref={cardRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={label}
        data-testid="training-card" data-place="panel" className="side-panel side-panel--tour">
        <div className="side-panel__head">
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="kicker" aria-live="polite" data-testid="training-count">{t.title} · {quiz ? 'knowledge check' : `step ${index + 1} of ${total}`}</div>
          </div>
          <button type="button" className="training-x" onClick={close} aria-label="Close the tutorial" data-testid="training-close">×</button>
        </div>
        <div className="side-panel__body">
          {quiz ? quizBody : (
            <>
              <div className="side-panel__picture">
                <GuideFace look={picture} size={96} testid={step.scene ? 'tour-scene' : 'tour-face'} />
              </div>
              <div className="training-title" style={{ fontSize: 18 }} data-testid="training-step-title">{step.title}</div>
              {words}
            </>
          )}
        </div>
        {!quiz && <div className="side-panel__foot">{controls}</div>}
      </aside>
    );
  } else {
    /* A phone: the foot of the screen, or the top when the lit control is in the lower half. */
    const low = rect && rect.top + rect.height / 2 > window.innerHeight / 2;
    const place: React.CSSProperties = low ? { left: 10, right: 10, top: 10 } : { left: 10, right: 10, bottom: 10 };
    card = (
      <div ref={cardRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={label}
        data-testid="training-card" data-place="card" className="training-card" style={place}>
        <div className="row" style={{ gap: 12, alignItems: 'flex-start' }}>
          {!quiz && <GuideFace look={picture} size={52} testid={step.scene ? 'tour-scene' : 'tour-face'} />}
          <div style={{ flex: 1, minWidth: 0 }}>
            {!quiz && (
              <>
                <div className="kicker" aria-live="polite" data-testid="training-count">{t.title} · step {index + 1} of {total}</div>
                <div className="training-title" style={{ marginTop: 4 }} data-testid="training-step-title">{step.title}</div>
              </>
            )}
            {quiz && <div className="kicker">{t.title}</div>}
          </div>
          <button type="button" className="training-x" onClick={close} aria-label="Close the tutorial" data-testid="training-close">×</button>
        </div>
        {quiz ? quizBody : <>{words}{controls}</>}
      </div>
    );
  }
  return (
    <div className="no-print" data-testid="training-tour" data-step={index} data-tutorial={t.id} data-reading={tour.reading ? 'true' : 'false'}>
      {/* Taps outside the tour land here and do nothing. */}
      <div aria-hidden="true" className="training-block" data-testid="training-block" />
      {rect && !quiz ? (
        <div aria-hidden="true" data-testid="training-spotlight" className="training-spot"
          style={{ left: rect.left - pad, top: rect.top - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }} />
      ) : (
        <div aria-hidden="true" className="training-dim" />
      )}
      {card}
    </div>
  );
}

/* ── The welcome at the first sign-in ──────────────────────────────── */
/* v136 (the owner, 18 October: "As we did for Puriflow Ops create a welcome section for the drivers app"): scenes,
   one for each part of the day for this role — the mascot doing it, Clara saying it (her lines are in
   packages/shared CLARA_LIVE_LINES, made in her voice once and kept), the words under her — and a pipe filling
   with water for how far along it is. Sound, Back and Next, and the two ways in are always on screen. */
const FIRST: Record<string, string> = { driver: 'start', technician: 'tech-start', management: 'mgmt-start' };
/* v136 (the owner, 18 October: "the welcome introduction plays for both old and new logins"): once per person, kept
   as its own row, so a login that has used the tutorials before sees it too; before, only a login with no tutorial
   history did. Answered either way, it does not come back. */
const LAUNCH_WELCOME = 'launch-welcome';
const WELCOME_SCENES: Record<string, { prefix: string; looks: string[] }> = {
  driver: { prefix: 'drv-welcome-', looks: ['welcome', 'scene-load-van', 'scene-handover', 'scene-route-phone', 'scene-submit', 'hello'] },
  technician: { prefix: 'tech-welcome-', looks: ['welcome', 'scene-tech-order', 'scene-tech-record', 'scene-route-phone', 'hello'] },
  management: { prefix: 'drv-welcome-m', looks: ['welcome', 'scene-location', 'hello'] },
  coordinator: { prefix: 'wh-welcome-', looks: ['welcome', 'hello'] }
};
const SOUND_KEY = 'puriflow:welcome-sound';
/* With the data saver on, her voice waits for a press, as everywhere else in the app (the words still show). */
const dataSaverAllowsVoice = () => !useAppStore.getState().dataSaver;
function SpeakerIcon({ on }: { on: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M11 5 6 9H2v6h4l5 4V5z" />
      {on ? <><path d="M15.5 8.5a5 5 0 0 1 0 7" /><path d="M19 5a10 10 0 0 1 0 14" /></> : <><path d="m22 9-6 6" /><path d="m16 9 6 6" /></>}
    </svg>
  );
}
const readMs = (t: string) => Math.max(4500, t.length * 58);
/* v140 (the owner, 19 October): Clara opens and closes the welcome; between, each part of the day is drawn with
   icons that move, as in Puriflow Ops' welcome, instead of the droplet. */
function Badge({ name, size = 64, tone, delay = 0, anim = 'pop' }: { name: Parameters<typeof Icon>[0]['name']; size?: number; tone?: string; delay?: number; anim?: 'pop' | 'none' }) {
  return (
    <span className={`pf-wb${anim === 'pop' ? ' pf-wb--pop' : ''}`} style={{ width: size, height: size, borderRadius: size * 0.3, color: tone, animationDelay: `${delay}ms` }}>
      <Icon name={name} size={Math.round(size * 0.5)} stroke={1.8} />
    </span>
  );
}
function Path({ delay = 0 }: { delay?: number }) {
  return <span className="pf-wa-path" aria-hidden="true"><span className="pf-wa-dot" style={{ animationDelay: `${delay}ms` }} /></span>;
}
export function WelcomeArt({ look }: { look: string }) {
  /* Ops v186 (the owner, 1 November: "remove Clara's intro video … it looks very ugly"): her face, still — no rings, no bobbing. */
  if (CLARA_LOOKS.includes(look)) {
    return (
      <div className="pf-wa pf-wa--clara" data-kind="clara">
        <ClaraAvatar size={104} face="dark" />
      </div>
    );
  }
  const GOOD = '#8EF0B4';
  let art: React.ReactElement;
  if (look === 'scene-load-van') {
    art = (<>
      <span className="pf-wa-stack">{[0, 1, 2].map((i) => <span key={i} className="pf-wa-drop" style={{ animationDelay: `${(2 - i) * 350}ms` }}><Icon name="bottle" size={34} stroke={1.6} /></span>)}</span>
      <span className="pf-wa-drive" style={{ animationDelay: '1100ms' }}><Badge name="truck" size={74} anim="none" /></span>
    </>);
  } else if (look === 'scene-handover') {
    art = (<><Badge name="bottle" size={60} /><Path delay={700} /><Badge name="hand" size={70} delay={600} /><Badge name="done" size={46} tone={GOOD} delay={2200} /></>);
  } else if (look === 'scene-route-phone' || look === 'scene-route') {
    art = (<><span className="pf-wa-drive"><Badge name="truck" size={64} anim="none" /></span><Path delay={1200} /><Badge name="pin" size={70} delay={900} /></>);
  } else if (look === 'scene-submit') {
    art = (<><Badge name="phone" size={70} /><span className="pf-wa-fly"><Icon name="send" size={30} /></span><Badge name="done" size={52} tone={GOOD} delay={1800} /></>);
  } else if (look === 'scene-tech-order') {
    art = (<><Badge name="clipList" size={74} /><Badge name="wrench" size={56} delay={700} /><Badge name="home" size={56} delay={1300} /></>);
  } else if (look === 'scene-tech-record') {
    art = (<><Badge name="filter" size={64} /><Path delay={600} /><Badge name="clipCheck" size={70} delay={500} /><Badge name="done" size={46} tone={GOOD} delay={2000} /></>);
  } else if (look === 'scene-location') {
    art = (<><Badge name="map" size={70} /><span className="pf-wa-pulse"><Badge name="pin" size={60} delay={500} /></span><Badge name="phone" size={56} delay={1100} /></>);
  } else {
    const [name] = LOOK_ICONS[look] ?? ['drop'];
    art = <Badge name={name} size={84} />;
  }
  return <div className="pf-wa" data-kind="icons" aria-hidden="true">{art}</div>;
}
export function welcomeScenesFor(role: string) {
  const w = WELCOME_SCENES[role] ?? WELCOME_SCENES.driver!;
  /* Ops v186: her intro (the opening "Hi, I'm Clara!" scene) is gone; the welcome starts on the work. Each line keeps
     its key, so the voice already made for it still plays. */
  return w.looks.map((look, i) => {
    const key = `${w.prefix}${i + 1}`;
    return { key, look, text: CLARA_LIVE_LINES.find((l) => l.key === key)?.text ?? '' };
  }).filter((s) => s.look !== 'welcome');
}
export function TrainingWelcome() {
  const driver = useAuthStore((s) => s.driver);
  const rows = useTrainingStore((s) => s.rows);
  const loaded = useTrainingStore((s) => s.loaded);
  const tour = useTrainingStore((s) => s.tour);
  const seen = useTrainingStore((s) => s.welcomeSeen);
  const seeWelcome = useTrainingStore((s) => s.seeWelcome);
  const save = useTrainingStore((s) => s.save);
  const start = useTrainingStore((s) => s.start);
  const { own } = useTutorials();
  const ref = useRef<HTMLDivElement>(null);
  const due = !!driver && !tour && !seen && !rows[LAUNCH_WELCOME] && own.length > 0 && trainingUiWanted();
  const show = due && loaded;
  /* v140: straight after the undertaking, the welcome's backdrop until this login's progress is read. */
  const afterFirstUse = useTrainingStore((s) => s.afterFirstUse);
  const pending = due && !loaded && afterFirstUse;
  const scenes = useMemo(() => welcomeScenesFor(driver?.role ?? 'driver'), [driver?.role]);
  const [i, setI] = useState(0);
  const [frac, setFrac] = useState(0);
  const [sound, setSoundState] = useState(() => { try { return localStorage.getItem(SOUND_KEY) !== 'off'; } catch { return true; } });
  const [water, setWater] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  const last = i === scenes.length - 1;
  const scene = scenes[i]!;
  useEffect(() => { if (show) ref.current?.focus(); }, [show]);
  const quiet = () => { if (audio.current) { audio.current.onended = null; audio.current.onerror = null; audio.current.pause(); } };
  /* Each scene: her line when the sound is on, and the next scene when she has said it; otherwise long enough to read. */
  useEffect(() => {
    if (!show) return;
    let alive = true;
    let t: ReturnType<typeof setTimeout> | undefined;
    let tick: ReturnType<typeof setInterval> | undefined;
    setFrac(0);
    const next = () => { if (alive && !last) setI((x) => Math.min(x + 1, scenes.length - 1)); };
    const read = () => {
      if (!alive || last) return;
      const ms = readMs(scene.text);
      const started = Date.now();
      tick = setInterval(() => { if (alive) setFrac(Math.min(1, (Date.now() - started) / ms)); }, 120);
      t = setTimeout(() => { clearInterval(tick); next(); }, ms);
    };
    const src = sound ? liveLineSrc(scene.key) : null;
    if (src && dataSaverAllowsVoice()) {
      const a = audio.current ?? (audio.current = new Audio());
      a.src = src;
      a.onended = () => { if (alive) t = setTimeout(next, 700); };
      a.onerror = () => read();
      a.ontimeupdate = () => { if (alive && a.duration) setFrac(a.currentTime / a.duration); };
      a.play().catch(() => read());
    } else read();
    return () => { alive = false; clearTimeout(t); clearInterval(tick); quiet(); };
  }, [show, i, sound]); // eslint-disable-line react-hooks/exhaustive-deps
  if (pending) return <div className="training-welcome pf-welcome no-print" aria-hidden="true" data-testid="welcome-pending" />;
  if (!show && !water) return null;
  if (!show) return <div className="pf-welcome-water" aria-hidden="true" data-testid="welcome-water" onAnimationEnd={() => setWater(false)} />;
  const first = own.find((t) => t.id === FIRST[driver!.role]) ?? own[0]!;
  const name = driver!.name.trim().split(/\s+/)[0];
  const setSound = (on: boolean) => { if (!on) quiet(); setSoundState(on); try { localStorage.setItem(SOUND_KEY, on ? 'on' : 'off'); } catch { /* this visit only */ } };
  const leave = (then: () => void) => {
    quiet();
    try { if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) setWater(true); } catch { /* no water */ }
    then();
  };
  const progress = Math.min(1, (i + (last ? 1 : frac)) / scenes.length);
  const parts = scene.text.split(/(Show me around|Go straight in|Help)/);
  return (
    <div className="training-welcome pf-welcome no-print" role="dialog" aria-modal="true" aria-label="Welcome to Puriflow Logistics" data-testid="training-welcome" data-scene={i + 1}>
      <div ref={ref} tabIndex={-1} className="training-welcome__card pf-welcome__card">
        <div className="pf-welcome__top">
          <span className="pf-welcome__hello">Welcome, {name}.</span>
          <button type="button" className="pf-welcome__ctl" data-testid="welcome-sound" aria-pressed={sound} aria-label={sound ? 'Sound off' : 'Sound on'}
            onClick={() => setSound(!sound)}><SpeakerIcon on={sound} /></button>
        </div>
        <div key={`s-${i}`} className="pf-welcome__scene" data-testid="welcome-art" data-look={scene.look}>
          <WelcomeArt look={scene.look} />
        </div>
        <p key={`c-${i}`} className="pf-welcome__caption" data-testid="welcome-caption" aria-live="polite">
          {parts.map((p, k) => (/^(Show me around|Go straight in|Help)$/.test(p) ? <strong key={k}>{p}</strong> : <span key={k}>{p}</span>))}
        </p>
        <div className="pf-welcome__nav">
          <button type="button" className="pf-welcome__ctl" data-testid="welcome-prev" aria-label="Back" disabled={i === 0} onClick={() => { quiet(); setI(Math.max(0, i - 1)); }}>‹</button>
          <div className="pf-welcome__pipe" role="progressbar" aria-label="The welcome" aria-valuemin={0} aria-valuemax={scenes.length} aria-valuenow={i + 1}>
            <div className="pf-welcome__water" style={{ width: `${progress * 100}%` }} />
          </div>
          <button type="button" className="pf-welcome__ctl" data-testid="welcome-next" aria-label="Next" disabled={last} onClick={() => { quiet(); setI(Math.min(scenes.length - 1, i + 1)); }}>›</button>
        </div>
        <div className="row pf-welcome__ways" style={{ gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
          <button className={`btn btn-primary${last ? ' pf-welcome__glow' : ''}`} data-testid="welcome-start"
            onClick={() => leave(() => { seeWelcome(); save(LAUNCH_WELCOME, 'finish'); save('welcome', 'start'); start(first, 0); })}>Show me around</button>
          <button className="btn btn-secondary" data-testid="welcome-skip" onClick={() => leave(() => { seeWelcome(); save(LAUNCH_WELCOME, 'skip'); if (!rows.welcome) save('welcome', 'skip'); })}>Go straight in</button>
        </div>
      </div>
    </div>
  );
}

/* ── Help me: a button in the header, a panel at the right ─────────────
   Not on the signature screens (a finger signing must not open help) nor
   on the printable notes. */
const HELP_HIDDEN = [/^\/sign\//, /^\/jobcard\//, /^\/note\//, /^\/jobcard-note\//, /^\/login/, /^\/install/];
function helpShown(pathname: string, signedIn: boolean) {
  return signedIn && trainingUiWanted() && !HELP_HIDDEN.some((r) => r.test(pathname));
}

export function HelpButton() {
  const driver = useAuthStore((s) => s.driver);
  const open = useTrainingStore((s) => s.helpOpen);
  const tour = useTrainingStore((s) => s.tour);
  const setHelp = useTrainingStore((s) => s.setHelp);
  const location = useLocation();
  if (!helpShown(location.pathname, !!driver)) return null;
  return (
    <button type="button" className="help-top" data-testid="help-me" aria-label="Help" aria-expanded={open} aria-controls="help-panel"
      onClick={() => { if (!tour) setHelp(!open); }}>
      {/* Ops v109 (the Master Audit's TUT-04): the help icon hovers, background removed — the one
          picture the office asked to cut out (v99); the scenes keep theirs. */}
      <GuideFace look="support-float" size={30} testid="help-me-face" mascot />
      <span className="help-top__label">Help</span>
    </button>
  );
}

export function HelpPanel() {
  const driver = useAuthStore((s) => s.driver);
  const open = useTrainingStore((s) => s.helpOpen);
  const tour = useTrainingStore((s) => s.tour);
  const setHelp = useTrainingStore((s) => s.setHelp);
  const start = useTrainingStore((s) => s.start);
  const { own } = useTutorials();
  const location = useLocation();
  const navigate = useNavigate();
  const wide = useWide();
  const [q, setQ] = useState('');
  const shown = open && !tour && helpShown(location.pathname, !!driver);
  useDock(shown, wide);
  const topics = useMemo(() => helpTopicsFor(location.pathname, own).slice(0, 6), [location.pathname, own]);
  const hits = useMemo(() => trainingSearch(q, own, 8), [q, own]);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => { if (shown) ref.current?.focus(); }, [shown]);
  /* Signing in as someone else, or a screen where help is not shown, closes it. */
  useEffect(() => { if (open && !helpShown(location.pathname, !!driver)) setHelp(false); }, [location.pathname, driver, open, setHelp]);
  /* v140: Back closes Help. */
  useBackLayer(open, () => setHelp(false));
  if (!shown || !driver) return null;
  const go = (path: string) => { setHelp(false); navigate(path); };
  const topic = (x: { tutorial: Tutorial; index: number }) => { setQ(''); start(x.tutorial, x.index); };
  return (
    <>
      {/* On a phone the panel covers the screen; tapping beside it does nothing. */}
      {!wide && <div aria-hidden="true" className="side-scrim no-print" />}
      <aside ref={ref} id="help-panel" tabIndex={-1} role="dialog" aria-modal={!wide} aria-label="Help" data-testid="help-card"
        data-place={wide ? 'docked' : 'over'} className="side-panel side-panel--help no-print">
        <div className="side-panel__head">
          <GuideFace look="support-float" size={56} testid="help-card-face" mascot />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="training-title">{greeting(driver.name)}</div>
            <div className="muted-text">What can I help you with?</div>
          </div>
          <button type="button" className="training-x" onClick={() => setHelp(false)} aria-label="Close help" data-testid="help-close">×</button>
        </div>
        <div className="side-panel__body">
          <label className="kicker" htmlFor="help-q">Search the help</label>
          <input id="help-q" className="input help-search-input" type="search" value={q} onChange={(e) => setQ(e.target.value)}
            placeholder="e.g. couldn't deliver, signature" data-testid="help-q" autoComplete="off" />
          {q.trim() ? (
            <div className="help-topics" data-testid="help-hits">
              {hits.map((x) => (
                <button key={x.id} type="button" className="help-topic" data-testid="help-hit" onClick={() => topic(x)}>
                  <GuideFace look={x.tutorial.steps[x.index]?.scene ?? x.tutorial.scene} size={34} />
                  <span><span className="muted-text" style={{ display: 'block', fontSize: 12 }}>{x.tutorial.title}</span>{x.title}</span>
                </button>
              ))}
              {!hits.length && <div className="muted-text">Nothing found for “{q.trim()}”. </div>}
            </div>
          ) : (
            <>
              <div className="kicker" style={{ marginTop: 14 }}>On this screen</div>
              <div className="help-topics" data-testid="help-topics">
                {topics.map((x) => (
                  <button key={x.id} type="button" className="help-topic" data-testid="help-topic" onClick={() => topic(x)}>
                    <GuideFace look={x.tutorial.steps[x.index]?.scene ?? x.tutorial.scene} size={34} />
                    <span>{x.title}</span>
                  </button>
                ))}
                {!topics.length && <div className="muted-text">No tutorial covers this screen yet.</div>}
              </div>
            </>
          )}
        </div>
        <div className="side-panel__foot">
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button className="btn btn-secondary help-btn" data-testid="help-all" onClick={() => go('/training?view=tutorials')}>All tutorials</button>
            <button className="btn btn-secondary help-btn" data-testid="help-search" onClick={() => go('/training?view=help')}>Quick help</button>
          </div>
        </div>
      </aside>
    </>
  );
}

/* Everything the guide puts over the screens, loaded with the person. */
export function TrainingLayer() {
  const driver = useAuthStore((s) => s.driver);
  const load = useTrainingStore((s) => s.load);
  const flushPending = useTrainingStore((s) => s.flushPending);
  /* Read only where the guide is shown: an automated browser does not ask the server for it. */
  useEffect(() => { if (trainingUiWanted()) void load(driver?.id ?? null); }, [driver?.id, load]);
  useEffect(() => {
    window.addEventListener('online', flushPending);
    return () => window.removeEventListener('online', flushPending);
  }, [flushPending]);
  if (!driver) return null;
  return (
    <>
      <TrainingTour />
      <TrainingWelcome />
      <HelpPanel />
    </>
  );
}

export type { ProgressRow };
