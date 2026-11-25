import { Router } from 'express';
import { z } from 'zod';
import { rateLimit } from '../middleware/rateLimit.js';
import { errorAlertsOn, reportError } from '../services/errorReport.js';

/**
 * POST /client-errors — a phone's own crash, passed on to Sentry
 * (services/errorReport.ts; Ops v104, "set up sentry for drivers app").
 *
 * The app sends what broke, the screen's address and its build — never
 * what was on the screen. No sign-in is needed (a crash on the sign-in
 * screen counts too), so it is held tight: ten a minute from one
 * connection, a few kilobytes each, and the same fault once in ten
 * minutes. With alerts off it answers and sends nothing.
 */
export const clientErrorsRouter = Router();

clientErrorsRouter.use(rateLimit({ windowMs: 60_000, max: 10, message: 'Too many error reports from this connection.' }));

const reportSchema = z.object({
  kind: z.enum(['error', 'unhandledrejection']).default('error'),
  message: z.string().trim().min(1).max(500),
  stack: z.string().max(4000).optional(),
  /* The screen's address alone: anything after ? or # is dropped. */
  where: z.string().max(200).optional(),
  build: z.string().max(40).optional()
});

clientErrorsRouter.post('/', async (req, res) => {
  const parsed = reportSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: 'That is not an error report.' });
  const r = parsed.data;
  if (!errorAlertsOn()) return res.status(202).json({ reported: false });
  const name = /^([A-Za-z]*Error):\s/.exec(r.message)?.[1] ?? 'PhoneError';
  const err = new Error(r.message.replace(/^[A-Za-z]*Error:\s/, ''));
  err.name = name;
  err.stack = r.stack ?? `${name}: ${err.message}`;
  const screen = (r.where ?? '').split(/[?#]/)[0]!.slice(0, 200);
  const reported = await reportError(err, {
    where: 'phone',
    platform: 'javascript',
    tags: { screen: screen || 'unknown', build: r.build || 'unknown', kind: r.kind },
    extra: { browser: String(req.get('user-agent') ?? '').slice(0, 300) }
  });
  res.status(202).json({ reported });
});
