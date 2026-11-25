/**
 * v219.8 (P1-8): extra time for a driver or technician outside the sign-in hours, answered by Management in Puriflow
 * Ops. The rules are the office's after-hours time (Ops services/afterHours.ts, v93), so the field and the office are
 * treated alike:
 *   · 30 minutes, 1 hour or 2 hours, with why;
 *   · asked from the sign-in screen once the hours are over, or from inside the app in the last 15 minutes;
 *   · answered within 30 minutes, or it lapses; three asks in any twelve hours;
 *   · the time runs from the answer — or from the close, when the yes comes before it;
 *   · Management may end it early.
 * The ask goes to the office on the kept, signed events channel (services/opsEvents.ts); the answer comes back signed
 * (/integrations/extra-time/answer). While a yes runs the access check lets this login in (auth/middleware.ts).
 */
import crypto from 'node:crypto';
import { pool, withTransaction } from '../db/pool.js';
import { accessWindow } from '../auth/accessWindow.js';
import { reportToOps } from './opsEvents.js';
import { pushToDriver } from './push.js';

export const EXTRA_MINUTES = [30, 60, 120] as const;
export const ANSWER_WITHIN_MINUTES = 30;
export const PER_TWELVE_HOURS = 3;
export const ASK_BEFORE_CLOSE_MINUTES = 15;

export const spanWords = (m: number) => (m === 30 ? '30 minutes' : m === 60 ? '1 hour' : `${m / 60} hours`);
const hash = (t: string) => crypto.createHash('sha256').update(t).digest('hex');

/** Minutes from now to today's close while the hours are open; otherwise 0. */
export function minutesToClose(at: Date = new Date()): number {
  const local = new Date(at.getTime() + accessWindow.tzOffsetHours * 3_600_000);
  const minute = local.getUTCHours() * 60 + local.getUTCMinutes();
  const open = accessWindow.openHour * 60, close = accessWindow.closeHour * 60;
  return minute >= open && minute < close ? close - minute : 0;
}

/** When a yes given now runs out: from now, or from the close when the yes comes before it. */
export const expiryOf = (granted: number, at: Date = new Date()) => new Date(at.getTime() + (minutesToClose(at) + granted) * 60_000);

type Row = { id: string; driver_id: string; minutes: number; reason: string; status: string; requested_at: Date; answered_at: Date | null;
  answered_name: string | null; answer_note: string | null; granted_minutes: number | null; expires_at: Date | null };
const COLS = 'id::text, driver_id::text, minutes, reason, status, requested_at, answered_at, answered_name, answer_note, granted_minutes, expires_at';

export function statusOf(r: Pick<Row, 'status' | 'requested_at' | 'expires_at'>, at: Date = new Date()): string {
  if (r.status === 'pending' && at.getTime() - new Date(r.requested_at).getTime() > ANSWER_WITHIN_MINUTES * 60_000) return 'expired';
  if (r.status === 'approved' && r.expires_at && new Date(r.expires_at).getTime() <= at.getTime()) return 'expired';
  return r.status;
}

/* ── "Has this login time right now?" — asked only outside the hours; kept 15 s a login ── */
const cache = new Map<string, { at: number; until: Date | null }>();
export const forgetExtra = (driverId: string) => cache.delete(driverId);
export async function activeExtraTime(driverId: string): Promise<Date | null> {
  const hit = cache.get(driverId);
  if (hit && Date.now() - hit.at < 15_000 && (!hit.until || hit.until.getTime() > Date.now())) return hit.until;
  const { rows: [r] } = await pool.query<{ expires_at: Date }>(
    `select expires_at from extra_time where driver_id = $1 and status = 'approved' and expires_at > now() order by expires_at desc limit 1`, [driverId]);
  const until = r ? new Date(r.expires_at) : null;
  cache.set(driverId, { at: Date.now(), until });
  return until;
}

/* ── The sign-in screen's ask: a short-lived proof that the password was right (never the password again) ── */
const proofs = new Map<string, { driverId: string; at: number }>();
export function askProof(driverId: string): string {
  const t = crypto.randomBytes(24).toString('base64url');
  for (const [k, v] of proofs) if (Date.now() - v.at > 10 * 60_000) proofs.delete(k);
  proofs.set(hash(t), { driverId, at: Date.now() });
  return t;
}
export function driverOfProof(t: string): string | null {
  const p = proofs.get(hash(String(t ?? '')));
  return p && Date.now() - p.at <= 10 * 60_000 ? p.driverId : null;
}

export class ExtraTimeRefusal extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }

/** An ask, made. The same one comes back while one is waiting; nobody's phone rings twice. */
export async function askForExtraTime(driver: { id: string; name: string; role: string; branch: string | null; login_code?: string },
  minutes: number, reason: string, opts: { fromApp?: boolean } = {}): Promise<{ id: string; token: string; again: boolean }> {
  const soon = minutesToClose();
  if (soon > 0 && !(opts.fromApp && soon <= ASK_BEFORE_CLOSE_MINUTES)) {
    throw new ExtraTimeRefusal(409, 'hours_open', soon > ASK_BEFORE_CLOSE_MINUTES
      ? `The app is open until ${String(accessWindow.closeHour).padStart(2, '0')}:00. Ask from ${ASK_BEFORE_CLOSE_MINUTES} minutes before then.`
      : 'The app is open — sign in as usual.');
  }
  const current = await activeExtraTime(driver.id);
  if (current) throw new ExtraTimeRefusal(409, 'time_active', `You have time until ${timeWords(current)}. Sign in as usual.`);
  const token = crypto.randomBytes(24).toString('base64url');
  const { rows: [waiting] } = await pool.query<{ id: string }>(
    `update extra_time set token_hash = $2 where id = (select id from extra_time where driver_id = $1 and status = 'pending'
       and requested_at > now() - ($3 || ' minutes')::interval order by requested_at desc limit 1) returning id::text`,
    [driver.id, hash(token), String(ANSWER_WITHIN_MINUTES)]);
  if (waiting) return { id: waiting.id, token, again: true };
  const { rows: [n] } = await pool.query<{ n: number }>(`select count(*)::int as n from extra_time where driver_id = $1 and requested_at > now() - interval '12 hours'`, [driver.id]);
  if ((n?.n ?? 0) >= PER_TWELVE_HOURS) throw new ExtraTimeRefusal(429, 'asked_enough', `You have asked ${PER_TWELVE_HOURS} times tonight. Call Management if it cannot wait.`);
  const { rows: [row] } = await pool.query<{ id: string; requested_at: Date }>(
    `insert into extra_time (driver_id, minutes, reason, token_hash) values ($1, $2, $3, $4) returning id::text, requested_at`,
    [driver.id, minutes, reason, hash(token)]);
  /* To the office, kept and sent (services/opsEvents.ts): Management answers there. */
  await reportToOps({ kind: 'extra-time', requestId: row!.id, name: driver.name, role: driver.role, branch: driver.branch ?? null,
    loginCode: driver.login_code ?? null, minutes, reason, at: new Date(row!.requested_at).toISOString() });
  console.log(`[extra-time] ${driver.login_code ?? driver.id} asked for ${spanWords(minutes)}`);
  return { id: row!.id, token, again: false };
}

export const timeWords = (d: Date) => new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Johannesburg' });

/** How an ask stands, for the screen that holds its token (never another login's). */
export async function extraTimeFor(id: string, token: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { rows: [r] } = await pool.query<Row & { token_hash: string }>(`select ${COLS}, token_hash from extra_time where id = $1`, [id]);
  if (!r || r.token_hash !== hash(String(token ?? ''))) return null;
  const status = statusOf(r);
  return { id: r.id, status, minutes: r.minutes, grantedMinutes: r.granted_minutes, until: r.expires_at && status === 'approved' ? new Date(r.expires_at).toISOString() : null,
    answeredBy: r.answered_name, note: r.answer_note, answerWithinMinutes: ANSWER_WITHIN_MINUTES };
}

/** Management's answer from the office (signed): yes for a span, no, or the time ended early. */
export async function applyExtraTimeAnswer(a: { requestId: string; decision: 'approved' | 'declined' | 'ended'; grantedMinutes?: number | null; by: string; note?: string | null;
  answeredAt?: string; until?: string }) {
  /* Stage C (v219.9.1 review, 2): one answer at a time for an ask — the row is locked for the whole decision (a transaction;
     "for update" outside one held nothing), so an End and a yes that arrive together never both read it pending. What
     reaches the phone goes after the commit. */
  const after: Array<() => void> = [];
  const out = await withTransaction(async (c) => {
    const { rows: [r] } = await c.query<Row>(`select ${COLS} from extra_time where id = $1 for update`, [a.requestId]);
    if (!r) return { applied: false, reason: 'No such ask.' };
    /* Stage C S5: judged as at the moment Management answered in Ops (an answer that reached a waking Driver App late is
       not "run out"); never a moment before the ask or after now. */
    const now = new Date();
    const said = a.answeredAt ? new Date(a.answeredAt) : null;
    const at = said && !Number.isNaN(said.getTime()) && said.getTime() <= now.getTime() && said.getTime() >= new Date(r.requested_at).getTime() ? said : now;
    const status = statusOf(r, at);
    /* Stage C round 2 (N3): the same answer again (Ops' ring retried after a slow reply that did land) is taken, not refused —
       else Ops would tell Management the phone did not take a yes it did. */
    if (r.status === a.decision) return { applied: true, status: r.status, ...(r.expires_at ? { until: new Date(r.expires_at).toISOString() } : {}), again: true };
    if (a.decision === 'ended') {
      /* Stage C (P1-8 B2): ended in Ops before its yes reached this app (the yes's ring delayed): the ask is closed here, so
         that late yes is refused and the time Management ended is never given. Nothing is pushed: the phone never had it. */
      if (r.status === 'pending') {
        await c.query(`update extra_time set status = 'ended', ended_at = now() where id = $1 and status = 'pending'`, [r.id]);
        return { applied: true, status: 'ended' };
      }
      if (r.status !== 'approved') return { applied: false, reason: `It is ${status}.` };
      await c.query(`update extra_time set status = 'ended', ended_at = now() where id = $1`, [r.id]);
      after.push(() => { forgetExtra(r.driver_id); void pushToDriver(r.driver_id, { title: 'Your extra time was ended', body: `${a.by} ended it.`, url: '/', tag: `extra-time-${r.id}` }).catch(() => {}); });
      return { applied: true, status: 'ended' };
    }
    if (status !== 'pending') return { applied: false, reason: `It is ${status}.` };
    if (a.decision === 'declined') {
      await c.query(`update extra_time set status = 'declined', answered_at = now(), answered_name = $2, answer_note = $3 where id = $1 and status = 'pending'`,
        [r.id, a.by.slice(0, 120), a.note?.slice(0, 300) ?? null]);
      after.push(() => void pushToDriver(r.driver_id, { title: 'Extra time: no', body: a.note ? `${a.by}: ${a.note}` : `${a.by} said no.`, url: '/login', tag: `extra-time-${r.id}` }).catch(() => {}));
      return { applied: true, status: 'declined' };
    }
    const granted = (EXTRA_MINUTES as readonly number[]).includes(Number(a.grantedMinutes)) ? Number(a.grantedMinutes) : r.minutes;
    /* The time Ops gave it to (one time on both apps), where it is a real time after the answer; else counted here. */
    const given = a.until ? new Date(a.until) : null;
    /* Stage C round 2 (N4): never later than this app's own window allows (its access hours), whatever time arrives. */
    const own = expiryOf(granted, at);
    const until = given && !Number.isNaN(given.getTime()) && given.getTime() > at.getTime() && given.getTime() <= own.getTime() ? given : own;
    if (given && !Number.isNaN(given.getTime()) && given.getTime() > own.getTime()) console.log(`[extra-time] ${r.id}: Ops gave until ${given.toISOString()}, kept to ${own.toISOString()}`);
    /* N5: a yes that arrives after the time it gave has run out is not applied (Ops tells Management). */
    if (until.getTime() <= now.getTime()) return { applied: false, reason: 'It ran out before it reached the phone.' };
    await c.query(`update extra_time set status = 'approved', answered_at = now(), answered_name = $2, granted_minutes = $3, expires_at = $4 where id = $1 and status = 'pending'`,
      [r.id, a.by.slice(0, 120), granted, until]);
    after.push(() => { forgetExtra(r.driver_id); void pushToDriver(r.driver_id, { title: `Extra time until ${timeWords(until)}`, body: `${a.by} gave you ${spanWords(granted)}.`, url: '/', tag: `extra-time-${r.id}` }).catch(() => {}); });
    console.log(`[extra-time] ${r.id}: ${spanWords(granted)} until ${timeWords(until)}`);
    return { applied: true, status: 'approved', until: until.toISOString() };
  });
  for (const f of after) f();
  return out;
}
