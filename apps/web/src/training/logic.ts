/* The rules of the tutorials, kept apart from the screens so they can
   be checked without a browser (tests/driver-training-logic.mjs). The
   same states and arithmetic as Puriflow Ops, so the two read alike. */
import type { Role } from '@puriflow/shared';
import { TRAINING, type QuizQuestion, type Tutorial } from './content';

export type TrainingStatus = 'not_started' | 'started' | 'in_progress' | 'completed' | 'skipped' | 'revisited';
export interface ProgressRow {
  status: TrainingStatus;
  step: number;
  steps: number;
  score: number | null;
  updatedAt: string;
  completedAt?: string | null;
}
export type ProgressRows = Record<string, ProgressRow>;

export const TRAINING_STATUS_LABEL: Record<TrainingStatus, string> = {
  not_started: 'Not started', started: 'Started', in_progress: 'In progress',
  completed: 'Completed', skipped: 'Skipped', revisited: 'Revisited'
};

/* What this person takes (the tour walks their own screens). */
export function tutorialsFor(role: Role | undefined): Tutorial[] {
  if (!role) return [];
  return TRAINING.filter((t) => t.roles.includes(role));
}
/* What this person may read besides: Management reads the team's. */
export function readingFor(role: Role | undefined): Tutorial[] {
  if (!role) return [];
  return TRAINING.filter((t) => !t.roles.includes(role) && (t.readers ?? []).includes(role));
}

export const done = (r?: ProgressRow) => r?.status === 'completed' || r?.status === 'revisited';

/* The next state after an action, so the screens and the tests agree. */
export function trainingNext(row: ProgressRow | undefined, action: 'start' | 'step' | 'finish' | 'skip', extra: Partial<ProgressRow> = {}): ProgressRow {
  const was = row?.status ?? 'not_started';
  const base: ProgressRow = { status: was, step: 0, steps: 0, score: null, ...(row ?? {}), ...extra, updatedAt: new Date().toISOString() };
  if (action === 'start') return { ...base, status: done(row) ? 'revisited' : 'started', step: extra.step ?? 0 };
  if (action === 'step') return { ...base, status: done(row) ? 'revisited' : 'in_progress' };
  if (action === 'finish') return { ...base, status: 'completed', completedAt: row?.completedAt ?? new Date().toISOString() };
  return { ...base, status: done(row) ? was : 'skipped' };
}

/* How far the person is, in the words the Progress page shows. */
export function trainingSummary(rows: ProgressRows, tutorials: Tutorial[]) {
  const total = tutorials.length;
  const finished = tutorials.filter((t) => done(rows[t.id])).length;
  const started = tutorials.filter((t) => ['started', 'in_progress'].includes(rows[t.id]?.status ?? '')).length;
  const steps = tutorials.reduce((s, t) => s + t.steps.length, 0);
  const stepsDone = tutorials.reduce((s, t) => {
    const r = rows[t.id];
    if (!r) return s;
    if (done(r)) return s + t.steps.length;
    return s + Math.min(t.steps.length, Number(r.step) || 0);
  }, 0);
  return { total, done: finished, started, steps, stepsDone, percent: steps ? Math.round((stepsDone / steps) * 100) : 0 };
}

/* Help me: the steps that belong to the screen you are on. */
export function helpTopicsFor(pathname: string, tutorials: Tutorial[]) {
  const out: { id: string; title: string; tutorial: Tutorial; index: number }[] = [];
  for (const t of tutorials) {
    t.steps.forEach((s, i) => {
      const w = s.where;
      if (!w) return;
      const here = (w.path && w.path === pathname) || (w.prefix && pathname.startsWith(w.prefix));
      if (here) out.push({ id: `${t.id}/${s.id}`, title: s.title, tutorial: t, index: i });
    });
  }
  return out;
}

const words = (s: string) => s.toLowerCase().replace(/[’']/g, '\'');
/* A small search over the tutorials this person may take or read. */
export function trainingSearch(q: string, tutorials: Tutorial[], limit = 12) {
  const terms = words(q).split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const hits: { id: string; title: string; tutorial: Tutorial; index: number; score: number }[] = [];
  for (const t of tutorials) {
    t.steps.forEach((s, i) => {
      const keys = words((s.keywords ?? []).join(' '));
      const hay = words(`${t.title} ${s.title} ${s.body} ${s.tip ?? ''} ${keys}`);
      let score = 0;
      for (const w of terms) {
        if (!hay.includes(w)) { score = 0; break; }
        /* A word in the step's title counts most, then one of its keywords. */
        score += words(s.title).includes(w) ? 3 : keys.includes(w) ? 2 : 1;
      }
      if (score) hits.push({ id: `${t.id}/${s.id}`, title: s.title, tutorial: t, index: i, score });
    });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}

/* The questions, as the app ships them or as Management reworded them. */
export function quizOf(t: Tutorial, edited: Record<string, QuizQuestion[]> | null | undefined): QuizQuestion[] {
  const own = edited?.[t.id];
  return Array.isArray(own) && own.length ? own : t.quiz;
}

/* A question set Management may save: the server says the same. */
export function quizProblems(questions: QuizQuestion[]): string | null {
  if (!questions.length) return 'Keep at least one question.';
  if (questions.length > 8) return 'Eight questions at most.';
  for (const [i, q] of questions.entries()) {
    if (!q.q.trim()) return `Question ${i + 1} has no words.`;
    if (q.options.length < 2 || q.options.length > 5) return `Question ${i + 1} needs two to five answers.`;
    if (q.options.some((o) => !o.trim())) return `Question ${i + 1} has an empty answer.`;
    if (!(q.answer >= 0 && q.answer < q.options.length)) return `Question ${i + 1}: choose which answer is right.`;
  }
  return null;
}

export const greeting = (name: string | undefined) => {
  const first = String(name ?? '').trim().split(/\s+/)[0];
  return first ? `Hey ${first}!` : 'Hello!';
};
