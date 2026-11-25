import crypto from 'node:crypto';

/* v136 (the owner, 18 October: "the same passkey option for Team logins"), as in Puriflow Ops: confirmed on the
   manager's own device (fingerprint, face or PIN, through the browser: no fingerprint ever reaches the app), the
   server hands back a short key that is good for five minutes, for that manager only, wherever the authorisation
   code is asked for. Kept in memory: a restart asks again. */
const STEP_UP_MS = 5 * 60_000;
const PREFIX = 'PASSKEY';
const keys = new Map<string, { driverId: string; until: number }>();

export function grantStepUp(driverId: string): { key: string; until: number } {
  const now = Date.now();
  for (const [k, v] of keys) if (v.until <= now) keys.delete(k);
  const key = `${PREFIX}${crypto.randomBytes(20).toString('hex').toUpperCase()}`;
  const until = now + STEP_UP_MS;
  keys.set(key, { driverId, until });
  return { key, until };
}

export function stepUpValid(driverId: string, supplied: unknown): boolean {
  const given = String(supplied ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!given.startsWith(PREFIX)) return false;
  const v = keys.get(given);
  return !!v && v.driverId === driverId && v.until > Date.now();
}
