import { pool } from '../db/pool.js';

/* Tutorials & training (v97). The progress states are Puriflow Ops's
   own, so the two apps read alike: not started, started, in progress,
   completed, skipped, revisited. */
export const TRAINING_STATUSES = ['not_started', 'started', 'in_progress', 'completed', 'skipped', 'revisited'] as const;
export type TrainingStatus = (typeof TRAINING_STATUSES)[number];

export interface TrainingRow {
  topic: string;
  status: TrainingStatus;
  step: number;
  steps: number;
  score: number | null;
  updatedAt: string;
  completedAt: string | null;
}

interface DbRow {
  topic: string;
  status: TrainingStatus;
  step: number;
  steps: number;
  score: number | null;
  updated_at: Date;
  completed_at: Date | null;
}
const toRow = (r: DbRow): TrainingRow => ({
  topic: r.topic, status: r.status, step: r.step, steps: r.steps, score: r.score,
  updatedAt: r.updated_at.toISOString(), completedAt: r.completed_at ? r.completed_at.toISOString() : null
});

export async function progressOf(driverId: string): Promise<TrainingRow[]> {
  const { rows } = await pool.query<DbRow>(
    'select topic, status, step, steps, score, updated_at, completed_at from training_progress where driver_id = $1 order by updated_at desc', [driverId]);
  return rows.map(toRow);
}

/* One tutorial's row, as the phone last left it. A completion is kept:
   the first finish date stays, and a later score replaces an earlier one
   only when it is given. */
export async function saveProgress(driverId: string, topic: string, p: { status: TrainingStatus; step: number; steps: number; score: number | null }): Promise<TrainingRow> {
  const { rows } = await pool.query<DbRow>(
    `insert into training_progress (driver_id, topic, status, step, steps, score, updated_at, completed_at)
     values ($1, $2, $3, $4, $5, $6, now(), case when $3 in ('completed', 'revisited') then now() end)
     on conflict (driver_id, topic) do update set
       status = excluded.status, step = excluded.step, steps = excluded.steps,
       score = coalesce(excluded.score, training_progress.score),
       updated_at = now(),
       completed_at = coalesce(training_progress.completed_at, excluded.completed_at)
     returning topic, status, step, steps, score, updated_at, completed_at`,
    [driverId, topic, p.status, p.step, p.steps, p.score]);
  return toRow(rows[0]!);
}

/* The team, for Management: every active worker, newest activity first. Read-only. */
export async function teamProgress(): Promise<{ id: string; name: string; role: string; progress: TrainingRow[] }[]> {
  const { rows: people } = await pool.query<{ id: string; name: string; role: string }>(
    'select id, name, role from drivers where active order by role, name');
  const { rows } = await pool.query<DbRow & { driver_id: string }>(
    'select driver_id, topic, status, step, steps, score, updated_at, completed_at from training_progress order by updated_at desc');
  return people.map((p) => ({ ...p, progress: rows.filter((r) => r.driver_id === p.id).map(toRow) }));
}

export interface QuizQuestion { q: string; options: string[]; answer: number; why: string }

export async function editedQuizzes(): Promise<Record<string, QuizQuestion[]>> {
  const { rows } = await pool.query<{ tutorial: string; questions: QuizQuestion[] }>('select tutorial, questions from training_quizzes');
  return Object.fromEntries(rows.map((r) => [r.tutorial, r.questions]));
}

export async function saveQuiz(tutorial: string, questions: QuizQuestion[], by: string): Promise<void> {
  await pool.query(
    `insert into training_quizzes (tutorial, questions, updated_by, updated_at) values ($1, $2::jsonb, $3, now())
     on conflict (tutorial) do update set questions = excluded.questions, updated_by = excluded.updated_by, updated_at = now()`,
    [tutorial, JSON.stringify(questions), by]);
}

export async function resetQuiz(tutorial: string): Promise<void> {
  await pool.query('delete from training_quizzes where tutorial = $1', [tutorial]);
}
