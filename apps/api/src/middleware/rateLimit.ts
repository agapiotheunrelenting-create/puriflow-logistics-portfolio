import type { NextFunction, Request, Response } from 'express';

/**
 * A fixed-window counter, held in memory.
 *
 * There was none at all, which meant a phone with a stuck retry loop
 * in a dead spot — the single most likely thing to happen to this app
 * — could hammer the API until it fell over for every other driver on
 * shift. It also meant nothing stood between a login form and a
 * dictionary.
 *
 * In memory rather than Redis, deliberately: this is one small service
 * for a handful of drivers, and a shared store would add a bill and a
 * boot dependency to defend against something that is not the threat.
 * On two instances the limit becomes per-instance, which is still a
 * limit.
 *
 * Keyed by the signed-in driver where there is one, so two drivers
 * behind the same depot wifi do not share a budget, and by address
 * otherwise, which is what covers the sign-in screen.
 */
interface Bucket {
  count: number;
  resetAt: number;
}

export function rateLimit(opts: {
  windowMs: number;
  max: number;
  key?: (req: Request) => string;
  message?: string;
}) {
  const buckets = new Map<string, Bucket>();
  const keyOf = opts.key ?? ((req: Request) => clientIp(req));

  /* Swept on a timer rather than on every request: a request-path
     sweep is O(n) on a hot path for no reason. */
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
  }, Math.max(opts.windowMs, 30_000));
  sweep.unref?.();

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const key = keyOf(req);
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + opts.windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;

    const retryAfter = Math.ceil((bucket.resetAt - now) / 1000);
    /* Two limiters can cover one route — the tight one on /auth and
       the general one behind it. The first to run is the more specific,
       so it reports; otherwise the general limit of 240 would overwrite
       it and the response would claim a ceiling the route does not
       actually have. */
    if (!res.getHeader('RateLimit-Limit')) {
      res.setHeader('RateLimit-Limit', String(opts.max));
      res.setHeader('RateLimit-Remaining', String(Math.max(0, opts.max - bucket.count)));
      res.setHeader('RateLimit-Reset', String(retryAfter));
    }

    if (bucket.count > opts.max) {
      res.setHeader('Retry-After', String(retryAfter));
      return res.status(429).json({
        error:
          opts.message ??
          'That is more requests than this system accepts in a moment. Try again shortly.'
      });
    }
    return next();
  };
}

/**
 * req.ip, not the first X-Forwarded-For entry. server.ts trusts one hop,
 * so Express takes the address Render's proxy appended — the one it saw
 * the connection come from — and ignores whatever the caller wrote in
 * front of it. The first entry was the caller's to set, and a rotating
 * header walked past the sign-in limit.
 */
function clientIp(req: Request): string {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

/** Signed-in driver where there is one, address otherwise. */
export const byDriverOrIp = (req: Request): string => {
  const driver = (req as Request & { driver?: { id?: string } }).driver?.id;
  return driver ? `d:${driver}` : `i:${clientIp(req)}`;
};
