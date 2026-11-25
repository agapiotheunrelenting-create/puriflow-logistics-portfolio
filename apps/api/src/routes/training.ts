import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../auth/middleware.js';
import { TRAINING_STATUSES, editedQuizzes, progressOf, resetQuiz, saveProgress, saveQuiz, teamProgress } from '../repo/training.js';

/* Tutorials & training (v97): the same guide Puriflow Ops has, on the
   phone. Every signed-in worker keeps their own progress; Management
   also reads the team's (read-only) and may reword a knowledge check.
   The tutorials themselves are part of the app and change with it. */
export const trainingRouter = Router();
trainingRouter.use(requireAuth);

const TOPIC = /^[a-z0-9-]{1,40}$/;

trainingRouter.get('/progress', async (req, res) => {
  res.json({ progress: await progressOf(req.auth!.driverId) });
});

const progressSchema = z.object({
  status: z.enum(TRAINING_STATUSES),
  step: z.number().int().min(0).max(99),
  steps: z.number().int().min(0).max(99),
  score: z.number().int().min(0).max(100).nullable().optional()
}).strict();

trainingRouter.put('/progress/:topic', async (req, res) => {
  const topic = String(req.params.topic);
  if (!TOPIC.test(topic)) return res.status(400).json({ error: 'Not a tutorial.' });
  const parsed = progressSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid request.' });
  const row = await saveProgress(req.auth!.driverId, topic, { ...parsed.data, score: parsed.data.score ?? null });
  res.json({ progress: row });
});

trainingRouter.get('/team', requireRole('management'), async (_req, res) => {
  res.json({ team: await teamProgress() });
});

trainingRouter.get('/quizzes', async (_req, res) => {
  res.json({ quizzes: await editedQuizzes() });
});

const text = (max: number) => z.string().trim().min(1).max(max);
const quizSchema = z.object({
  questions: z.array(z.object({
    q: text(240),
    options: z.array(text(160)).min(2).max(5),
    answer: z.number().int().min(0),
    why: z.string().trim().max(400).default('')
  }).strict().refine((x) => x.answer < x.options.length, { message: 'The right answer must be one of the answers.' })).min(1).max(8)
}).strict();

trainingRouter.put('/quizzes/:tutorial', requireRole('management'), async (req, res) => {
  const tutorial = String(req.params.tutorial);
  if (!TOPIC.test(tutorial)) return res.status(400).json({ error: 'Not a tutorial.' });
  const parsed = quizSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid request.' });
  await saveQuiz(tutorial, parsed.data.questions, req.auth!.driverId);
  res.json({ ok: true });
});

trainingRouter.delete('/quizzes/:tutorial', requireRole('management'), async (req, res) => {
  const tutorial = String(req.params.tutorial);
  if (!TOPIC.test(tutorial)) return res.status(400).json({ error: 'Not a tutorial.' });
  await resetQuiz(tutorial);
  res.json({ ok: true });
});
