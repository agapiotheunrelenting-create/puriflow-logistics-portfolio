/**
 * Error alerts — Sentry (Ops v104; the office, 5 October: "set up sentry
 * for drivers app").
 *
 * A fault this server did not expect, a background sweep that failed, and
 * a phone's own crash (passed on by POST /client-errors) go to Sentry,
 * which emails whoever set it up. Off until SENTRY_DSN is set on
 * puriflow-logistics-api (Render → Environment): with none, nothing is
 * sent and nothing changes.
 *
 * The same small envelope as the office app's (Puriflow-Ops,
 * api/src/lib/errors.ts): one POST over fetch, no SDK — the SDK brings a
 * large dependency tree for a handful of errors a week.
 *
 * What is sent: the kind of error, its wording, where in the code; for a
 * phone, the screen's address (no query), the app's build and the
 * browser. Never a customer, a login, a token, a signature, a photo or a
 * request body.
 *
 * The same fault is sent once in ten minutes: a phone stuck in a loop or
 * a sweep failing every minute would otherwise spend the month's Sentry
 * allowance in an afternoon. The console still has every one.
 */
const QUIET_MS = 10 * 60_000;
const lastSent = new Map<string, number>();

export function errorAlertsOn(): boolean {
  return dsnOf() !== null;
}

function dsnOf(): URL | null {
  const raw = (process.env.SENTRY_DSN ?? '').trim();
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return u.username && u.pathname.replace(/\//g, '') ? u : null;
  } catch {
    return null;
  }
}

export interface ErrorContext {
  /** server (a request that failed), phone (from the app), or a sweep's name. */
  where: string;
  /** Short facts Sentry can group and filter by: the route pattern, the app's build. */
  tags?: Record<string, string>;
  /** Anything else worth reading beside the stack. Nothing personal. */
  extra?: Record<string, unknown>;
  platform?: 'node' | 'javascript';
}

/** Sends it, unless alerts are off or the same fault went in the last ten minutes. True when sent. */
export async function reportError(err: unknown, ctx: ErrorContext = { where: 'server' }): Promise<boolean> {
  const dsn = dsnOf();
  if (!dsn) return false;
  const e = err instanceof Error ? err : new Error(typeof err === 'string' ? err : JSON.stringify(err ?? null));
  const key = `${ctx.where}|${e.name}|${e.message}`.slice(0, 500);
  const now = Date.now();
  if ((lastSent.get(key) ?? 0) > now - QUIET_MS) return false;
  lastSent.set(key, now);
  if (lastSent.size > 500) {
    for (const [k, at] of lastSent) if (at <= now - QUIET_MS) lastSent.delete(k);
  }
  try {
    const projectId = dsn.pathname.replace(/\//g, '');
    const url = `${dsn.protocol}//${dsn.host}/api/${projectId}/store/`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Sentry-Auth': `Sentry sentry_version=7, sentry_key=${dsn.username}, sentry_client=puriflow-logistics/1.0`
      },
      body: JSON.stringify({
        platform: ctx.platform ?? 'node',
        environment: process.env.NODE_ENV || 'production',
        level: 'error',
        server_name: 'puriflow-logistics-api',
        release: (process.env.RENDER_GIT_COMMIT ?? '').slice(0, 7) || undefined,
        tags: { app: 'driver-app', where: ctx.where, ...(ctx.tags ?? {}) },
        exception: { values: [{ type: e.name, value: e.message.slice(0, 1000), stacktrace: { frames: [] } }] },
        extra: { stack: (e.stack ?? '').slice(0, 8000), ...(ctx.extra ?? {}) }
      }),
      signal: AbortSignal.timeout(5000)
    });
    return res.ok;
  } catch {
    /* The error reporter failing must never become the error. */
    return false;
  }
}

/** For the tests: forget what was sent, so the same fault can be sent again. */
export function forgetSentErrors(): void {
  lastSent.clear();
}
