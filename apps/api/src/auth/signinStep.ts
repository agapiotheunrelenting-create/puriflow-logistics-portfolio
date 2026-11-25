import { createHash, randomBytes } from 'node:crypto';

/**
 * The passkey after the password, for Management (the owner, 25 October: "the same as Ops, with the existing code
 * as the fallback on a device without one"), as Puriflow Ops has had since v161.
 *
 * The right password no longer opens the app for a management login on its own: it opens a step, good for ten
 * minutes, in which the manager confirms with their passkey (finger, face or the phone's PIN), or — on a device
 * with no passkey for this login — types the authorisation code. Only then is a session made, and everything after
 * it (a password still to choose, the undertaking, the email) carries on exactly as before.
 *
 * The phone holds a random token for the step; the server keeps only its hash, in memory (one server; a restart
 * asks for the password again). Five refusals end the step. SIGNIN_PASSKEY=false turns the step off (the test copy).
 */
const STEP_MS = 10 * 60_000;
const MAX_TRIES = 5;
const steps = new Map<string, { driverId: string; until: number; tries: number }>();
const hashOf = (token: string) => createHash('sha256').update(token).digest('hex');
const sweep = () => { const now = Date.now(); for (const [k, v] of steps) if (v.until <= now) steps.delete(k); };

export const signInStepOn = () => process.env.SIGNIN_PASSKEY !== 'false';

export function startSignInStep(driverId: string): string {
  sweep();
  const token = randomBytes(32).toString('base64url');
  steps.set(hashOf(token), { driverId, until: Date.now() + STEP_MS, tries: 0 });
  return token;
}

/** The step a token names, if it is still open: who it is for, and the key its passkey challenge is kept under. */
export function signInStepOf(token: unknown): { driverId: string; key: string } | null {
  if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
  const key = hashOf(token);
  const s = steps.get(key);
  if (!s || s.until <= Date.now()) { steps.delete(key); return null; }
  return { driverId: s.driverId, key: `signin:${key}` };
}

/** A refused passkey or code: the fifth ends the step, and the password is asked again. */
export function signInStepRefused(token: string): boolean {
  const key = hashOf(token);
  const s = steps.get(key);
  if (!s) return true;
  s.tries += 1;
  if (s.tries >= MAX_TRIES) { steps.delete(key); return true; }
  return false;
}

export function endSignInStep(token: string): void {
  steps.delete(hashOf(token));
}
