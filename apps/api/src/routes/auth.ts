import { Router, type Request, type Response } from 'express';
import { accessWindowMessage, passwordProblem, roleIsTimeRestricted, withinAccessWindow } from '@puriflow/shared';
import { accessWindow } from '../auth/accessWindow.js';
import { EXTRA_MINUTES, ExtraTimeRefusal, activeExtraTime, askForExtraTime, askProof, driverOfProof, extraTimeFor } from '../services/extraTime.js';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { activeVehicle, countRecentFailures, findActiveDriverById, findActiveDriverByLoginCode, getDriverById, recordLoginFailure, type DriverRow } from '../repo/drivers.js';
import { deviceApproved, holdDevice, type LoginDevice } from '../repo/devices.js';
import { endSignInStep, signInStepOf, signInStepOn, signInStepRefused, startSignInStep } from '../auth/signinStep.js';
import { PasskeyError, confirm, confirmOptions, passkeysOf, siteOf } from '../auth/passkeys.js';
import { checkCode } from './management.js';
import { createRefreshSession, isRefreshSessionValid, revokeAllSessionsForDriver, revokeSessionsForDevice, revokeOtherSessionsForDriver, revokeRefreshSession, sessionTrustedUntil, trustSession, viewOf } from '../repo/sessions.js';
import { pool } from '../db/pool.js';
import { signAccessToken, signRefreshToken, verifyAccessToken, verifyRefreshToken, type AccessTokenClaims } from '../auth/jwt.js';
import { requireAuth } from '../auth/middleware.js';
import { deviceForSignIn } from '../auth/deviceLock.js';
import { reportToOps } from '../services/opsEvents.js';
import { undertakingNeeded } from './undertaking.js';
import { tellOfficePassword } from '../services/passwordNotice.js';
import { getEmailProvider } from '../services/email.js';

export const authRouter = Router();

// Login is by a POPIA-safe login code (e.g. DEMODR3, DEMOTC4, DEMOMG1) rather than a name + SA ID
// number — the role is derived from the matched account, not chosen on the login screen.
const loginSchema = z.object({
  loginCode: z.string().min(1),
  password: z.string().min(1),
  /* 25 October: the phone's own id and a name for it (state/device.ts) — one phone per driver's or technician's login. */
  deviceId: z.string().trim().min(8).max(80).optional(),
  deviceName: z.string().trim().max(60).optional()
});
/* Whose login one phone holds. The office and Management sign in as before. */
const DEVICE_HELD_ROLES = new Set(['driver', 'technician']);
const saDay = (d: Date) => new Intl.DateTimeFormat('en-ZA', { day: 'numeric', month: 'short', timeZone: 'Africa/Johannesburg' }).format(d);
/* V91-DEV1: a new device waits for Management's yes; the login's other devices stay signed in. */
const waitingWords = (approved: LoginDevice[]) =>
  `This device waits for Management to approve it (Settings → Team logins).${approved.length ? ` Your ${approved.length === 1 ? `other device (${approved[0]!.deviceName || 'a phone'}, since ${saDay(approved[0]!.heldSince)}) stays` : `${approved.length} other devices stay`} signed in.` : ''}`;
const hasPasskeyHere = async (driverId: string, origin: string | undefined) => {
  try { return (await passkeysOf(driverId, siteOf(origin).rpId)).length > 0; } catch { return false; }
};

const GENERIC_LOGIN_ERROR = 'Those details were not recognised. Check your login code and password.';

/* ── The two sign-in ceilings ───────────────────────────────────────
   Both are failed attempts inside the last fifteen minutes.

   ACCOUNT_FAILURE_MAX guards one login code against having its
   password guessed. Five, and counted across every address, so an
   attacker moving to another connection does not get a fresh budget.

   IP_FAILURE_MAX guards against one connection working through a list
   of login codes. It is deliberately far above anything ordinary
   typing produces: at a branch every tablet shares one connection, and
   a ceiling low enough to be tripped by a colleague mistyping is an
   outage rather than a defence. Express already caps /auth at thirty
   REQUESTS per address per fifteen minutes (see server.ts), which is
   the harder stop; this one is about failures specifically.

   Both are settable, because the right number depends on how many
   people sit behind one address and only the office knows that. */
const ACCOUNT_FAILURE_MAX = Number(process.env.LOGIN_ACCOUNT_FAILURE_MAX ?? 5);
const IP_FAILURE_MAX = Number(process.env.LOGIN_IP_FAILURE_MAX ?? 20);

/* One message for both, on purpose. Saying "too many attempts on that
   login" would confirm that the login code exists, which hands an
   attacker the half of the problem they cannot otherwise solve. Which
   ceiling tripped goes to the server log, where the office can be told
   from it without it being an answer anybody can ask for. */
const LOCKED_OUT_ERROR = 'Too many failed attempts. Try again in 15 minutes or contact the office.';

authRouter.post('/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid request.' });
  }
  const { loginCode, password, deviceId, deviceName } = parsed.data;
  const ip = req.ip ?? 'unknown';

  const driver = await findActiveDriverByLoginCode(loginCode);
  const failures = await countRecentFailures(driver?.id ?? null, ip);
  const lockedAccount = failures.account >= ACCOUNT_FAILURE_MAX;
  const lockedIp = failures.ip >= IP_FAILURE_MAX;
  if (lockedAccount || lockedIp) {
    console.warn('[login] refused —',
      lockedAccount ? `login code locked (${failures.account} failures)` : '',
      lockedIp ? `address locked (${failures.ip} failures from ${ip})` : '');
    return res.status(429).json({ error: LOCKED_OUT_ERROR });
  }

  if (!driver) {
    await recordLoginFailure(null, ip);
    return res.status(401).json({ error: GENERIC_LOGIN_ERROR });
  }

  const pwOk = await bcrypt.compare(password, driver.password_hash);
  if (!pwOk) {
    await recordLoginFailure(driver.id, ip);
    return res.status(401).json({ error: GENERIC_LOGIN_ERROR });
  }

  // ── Access hours ──────────────────────────────────────────────────
  // Checked AFTER the password so the message cannot be used to probe
  // which login codes exist: a wrong password out of hours still reads
  // as a wrong password. Management is exempt.
  if (roleIsTimeRestricted(driver.role) && !withinAccessWindow(new Date(), accessWindow) && !(await activeExtraTime(driver.id))) {
    /* v219.8 (P1-8): the password was right, so the screen may ask Management for time — with a short-lived proof of
       that, never the password again. */
    return res.status(403).json({ error: accessWindowMessage(accessWindow), code: 'outside_access_hours', detail: { ask: { proof: askProof(driver.id), minutes: EXTRA_MINUTES } } });
  }

  /* 25 October: one phone per driver's or technician's login (repo/devices.ts). The first phone to sign in holds
     it; another is told which phone has it and sent to Management. Not a failed sign-in: the password was right.
     An older copy of the app sends no id and is let in as before, until it updates itself. */
  if (DEVICE_HELD_ROLES.has(driver.role) && deviceId) {
    const hold = await holdDevice(driver.id, deviceId, deviceName ?? '');
    if (!hold.ok) {
      console.log(`[login] ${driver.login_code} on a new device (${hold.waiting.deviceName || 'unnamed'}): waits for Management; ${hold.approved.length} approved device(s) stay`);
      /* Management is told once, when the device first asks (Ops: Team logins notices). */
      if (hold.first) {
        void reportToOps({ kind: 'login-change', action: 'device-waiting', loginCode: driver.login_code, name: driver.name, role: driver.role,
          by: hold.waiting.deviceName || 'a new device', at: new Date().toISOString() });
      }
      return res.status(409).json({ error: waitingWords(hold.approved), code: 'device_waiting',
        device: { name: hold.waiting.deviceName, since: hold.waiting.heldSince.toISOString() } });
    }
  }

  /* 25 October: Management confirms with a passkey after the password (auth/signinStep.ts), or with the
     authorisation code on a device with no passkey for this login — the same as Puriflow Ops. The session is
     made only when the step is done. */
  if (driver.role === 'management' && signInStepOn()) {
    const token = startSignInStep(driver.id);
    const kind = (await hasPasskeyHere(driver.id, req.get('origin'))) ? 'passkey' : 'code';
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ step: { kind, token, name: driver.name } });
  }
  return issueSignIn(driver, req, res, { phoneId: deviceId });
});

/** A session for a login whose sign-in is complete, and what the phone needs to carry on (the same answer whether
    a passkey or the code was asked for or not). */
async function issueSignIn(driver: DriverRow, req: Request, res: Response, opts: { passkey?: boolean; phoneId?: string } = {}) {
  /* V91-DEV1: a driver's or technician's sign-in on an approved device ends that device's earlier sessions only — the
     login's other approved devices stay signed in. Management (and an older app that sends no device id) keeps one
     session at a time, as before. */
  if (opts.phoneId && DEVICE_HELD_ROLES.has(driver.role)) await revokeSessionsForDevice(driver.id, opts.phoneId);
  else await revokeAllSessionsForDriver(driver.id);

  const sessionId = crypto.randomUUID();
  const claims: AccessTokenClaims = {
    sub: driver.id,
    name: driver.name,
    role: driver.role,
    vehicleVerified: driver.role !== 'driver',
    sid: sessionId
  };
  const accessToken = signAccessToken(claims);
  const refreshToken = signRefreshToken(driver.id, sessionId);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const heldPhone = opts.phoneId && DEVICE_HELD_ROLES.has(driver.role) ? opts.phoneId : null;
  await createRefreshSession(sessionId, driver.id, refreshToken, expiresAt, heldPhone);
  /* Stage C (L1): Management removed this device while it was signing in — the removal wins: the new session ends here. */
  if (heldPhone && !(await deviceApproved(driver.id, heldPhone))) {
    await revokeRefreshSession(sessionId);
    return res.status(409).json({ error: 'This device waits for Management to approve it (Settings → Team logins).', code: 'device_waiting' });
  }
  /* Only registered devices: the session tied to this device; a device not on the list yet (the lock off) registered
     here, its key in this same answer, so the app can never miss it. */
  await deviceForSignIn(req, res, { id: driver.id, name: driver.name }, sessionId);
  /* Ops v192.11: a Management sign-in confirmed with a passkey covers routine Team logins work until sign-out or
     12 hours (repo/sessions.ts). The authorisation code at sign-in does not. */
  const passkeyUntil = opts.passkey ? await trustSession(sessionId) : null;

  res.json({
    passkeyUntil: passkeyUntil ? passkeyUntil.toISOString() : null,
    accessToken,
    refreshToken,
    driver: { id: driver.id, name: driver.name, role: driver.role },
    /* v136: what this login still has to do before using the app — sign the undertaking (its version), give its
       email (a manager must; a driver or technician may) — and whether the owner keeps the passwords chosen. */
    firstUse: await firstUse(driver.id),
    requiresVehicleVerification: driver.role === 'driver',
    /* A password somebody else set — the seed's, Render's, or a manager's
       reset — is replaced by one the worker chooses before they go any
       further, as in Puriflow Ops. The phone asks; the choosing is below. */
    mustChangePassword: driver.password_set_by !== driver.id && !driver.password_kept_at
  });
}

/* ── 25 October: the passkey or the code after the password (Management) ───────────────────────────────────
   POST /auth/login/passkey/options  { token }            what the device is asked: to confirm with a passkey of this login's
   POST /auth/login/passkey          { token, response }  its answer, checked; then the session, exactly as a sign-in without the step
   POST /auth/login/code             { token, code }      the authorisation code instead, on a device with no passkey (checkCode's lock) */
const stepGone = (res: Response) => res.status(410).json({ error: 'That sign-in has lapsed. Start again with your password.', code: 'step_gone' });
const stepToken = z.string().min(20).max(100);

/* ── v219.8 (P1-8): extra time, asked from the sign-in screen and answered by Management in Puriflow Ops ── */
const extraAskSchema = z.object({
  proof: z.string().min(10).max(200),
  minutes: z.coerce.number().int().refine((n) => (EXTRA_MINUTES as readonly number[]).includes(n), { message: 'Choose 30 minutes, 1 hour or 2 hours.' }),
  reason: z.string().trim().min(3, 'Say in a few words what you need to finish.').max(300, 'Keep it under 300 characters.')
});
authRouter.post('/extra-time', async (req, res) => {
  const p = extraAskSchema.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.issues[0]?.message ?? 'Invalid request.' });
  const driverId = driverOfProof(p.data.proof);
  if (!driverId) return res.status(401).json({ error: 'Sign in again to ask.', code: 'proof_expired' });
  const { rows: [d] } = await pool.query<{ id: string; name: string; role: string; branch: string | null; login_code: string; active: boolean }>(
    'select id::text, name, role, branch, login_code, active from drivers where id = $1', [driverId]);
  if (!d?.active || !roleIsTimeRestricted(d.role as never)) return res.status(403).json({ error: 'This login cannot ask for time.' });
  try {
    const out = await askForExtraTime(d, p.data.minutes, p.data.reason);
    res.status(out.again ? 200 : 201).json(out);
  } catch (e) {
    if (e instanceof ExtraTimeRefusal) return res.status(e.status).json({ error: e.message, code: e.code });
    throw e;
  }
});
authRouter.get('/extra-time/:id', async (req, res) => {
  const out = await extraTimeFor(String(req.params.id), String(req.query.token ?? ''));
  if (!out) return res.status(404).json({ error: 'No such ask.' });
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ask: out });
});

authRouter.post('/login/passkey/options', async (req, res) => {
  const st = signInStepOf(req.body?.token);
  if (!st) return stepGone(res);
  try {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ options: await confirmOptions(st.driverId, st.key, req.get('origin')) });
  } catch (e) {
    if (e instanceof PasskeyError) return res.status(e.status).json({ error: e.message });
    throw e;
  }
});

authRouter.post('/login/passkey', async (req, res) => {
  const parsed = z.object({ token: stepToken, response: z.record(z.unknown()) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'No answer from the device.' });
  const st = signInStepOf(parsed.data.token);
  if (!st) return stepGone(res);
  const driver = await findActiveDriverById(st.driverId);
  if (!driver) { endSignInStep(parsed.data.token); return stepGone(res); }
  let device: string;
  try {
    device = await confirm(driver.id, st.key, parsed.data.response as never);
  } catch (e) {
    if (signInStepRefused(parsed.data.token)) return stepGone(res);
    if (e instanceof PasskeyError) return res.status(e.status).json({ error: e.message });
    throw e;
  }
  endSignInStep(parsed.data.token);
  console.log(`[login] ${driver.login_code} confirmed with a passkey (${device})`);
  return issueSignIn(driver, req, res, { passkey: true });
});

authRouter.post('/login/code', async (req, res) => {
  const parsed = z.object({ token: stepToken, code: z.string().min(1).max(40) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Enter the authorisation code.' });
  const st = signInStepOf(parsed.data.token);
  if (!st) return stepGone(res);
  const driver = await findActiveDriverById(st.driverId);
  if (!driver) { endSignInStep(parsed.data.token); return stepGone(res); }
  const check = checkCode(driver.id, parsed.data.code);
  if (!check.ok) {
    if (signInStepRefused(parsed.data.token)) return stepGone(res);
    return res.status(check.status).json({ error: check.error });
  }
  endSignInStep(parsed.data.token);
  console.log(`[login] ${driver.login_code} confirmed with the authorisation code`);
  return issueSignIn(driver, req, res);
});

/* 25 October: the vehicles a driver taps at sign-in — the truck and the bakkie (the owner's plates, seeded). */
authRouter.get('/vehicles', requireAuth, async (_req, res) => {
  const { rows } = await pool.query<{ registration: string; description: string }>(
    `select registration, description from vehicles where active order by description, registration`);
  res.json({ vehicles: rows });
});

/* ── Choosing your own password ──────────────────────────────────────
   The current password is asked for again, so a phone left signed in on
   the dashboard cannot have its password changed by whoever picks it up.
   A wrong one counts towards the same lock as a wrong sign-in: the
   fifth inside fifteen minutes locks the login, so this cannot be used to
   guess the password either. */
const ownPasswordSchema = z.object({
  current: z.string().min(1, 'Enter your current password.'),
  next: z.string().min(1, 'Enter the new password.')
});

authRouter.post('/password', requireAuth, async (req, res) => {
  const parsed = ownPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid request.' });
  }
  const { current, next } = parsed.data;
  const ip = req.ip ?? 'unknown';
  const me = await getDriverById(req.auth!.driverId);
  if (!me || !me.active) return res.status(401).json({ error: 'Account is no longer active.' });

  const failures = await countRecentFailures(me.id, ip);
  if (failures.account >= ACCOUNT_FAILURE_MAX || failures.ip >= IP_FAILURE_MAX) {
    return res.status(429).json({ error: LOCKED_OUT_ERROR });
  }
  if (!(await bcrypt.compare(current, me.password_hash))) {
    await recordLoginFailure(me.id, ip);
    /* 403, not 401: the phone answers a 401 by renewing its sign-in and
       asking again, which would count one wrong password twice. */
    return res.status(403).json({ error: 'Your current password is not right.', code: 'wrong_current_password' });
  }
  const problem = passwordProblem(next, me.login_code);
  if (problem) return res.status(400).json({ error: problem });
  if (next === current) return res.status(400).json({ error: 'Choose a password different from the one you have now.' });

  const hash = await bcrypt.hash(next, 10);
  const { rows } = await pool.query<{ password_changed_at: Date }>(
    `update drivers set password_hash = $2, password_changed_at = now(), password_set_by = id, password_kept_at = null
      where id = $1 returning password_changed_at`,
    [me.id, hash]
  );
  /* This device stays signed in; any other signed in as this worker is
     signed out — whoever knew the old password is not left holding a
     session made with it. */
  await revokeOtherSessionsForDriver(me.id, req.auth!.sid);
  tellOfficePassword(me, 'chosen');
  console.log(`[password] ${me.login_code} chose their own password`);
  res.json({ status: 'changed', changedAt: rows[0]?.password_changed_at ?? new Date() });
});

/* ── Keeping the password one was given (v92) ────────────────────────
   The office, 30 September: at the first sign-in, "an option to select to
   use the automatic generated password or to set new password". The
   password is asked for again, as for a change, counts towards the same
   lock when wrong, and must still meet the rules. Kept, it is recorded, so
   the Passwords screen says so: whoever set it still knows it. */
const keepSchema = z.object({ current: z.string().min(1, 'Enter your password.') });

authRouter.post('/password/keep', requireAuth, async (req, res) => {
  const parsed = keepSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid request.' });
  }
  const { current } = parsed.data;
  const ip = req.ip ?? 'unknown';
  const me = await getDriverById(req.auth!.driverId);
  if (!me || !me.active) return res.status(401).json({ error: 'Account is no longer active.' });

  const failures = await countRecentFailures(me.id, ip);
  if (failures.account >= ACCOUNT_FAILURE_MAX || failures.ip >= IP_FAILURE_MAX) {
    return res.status(429).json({ error: LOCKED_OUT_ERROR });
  }
  if (!(await bcrypt.compare(current, me.password_hash))) {
    await recordLoginFailure(me.id, ip);
    return res.status(403).json({ error: 'Your password is not right.', code: 'wrong_current_password' });
  }
  /* Already their own: nothing to decide. */
  if (me.password_set_by === me.id) return res.json({ status: 'own' });
  const problem = passwordProblem(current, me.login_code);
  if (problem) return res.status(400).json({ error: `The password you were given cannot be kept: ${problem} Choose your own.` });

  await pool.query(`update drivers set password_kept_at = now() where id = $1`, [me.id]);
  tellOfficePassword(me, 'kept');
  console.log(`[password] ${me.login_code} kept the password they were given`);
  res.json({ status: 'kept' });
});

const verifyVehicleSchema = z.object({ registration: z.string().min(1) });

authRouter.post('/verify-vehicle', requireAuth, async (req, res) => {
  if (req.auth!.role !== 'driver') {
    return res.status(400).json({ error: 'Only driver accounts verify a vehicle.' });
  }
  const parsed = verifyVehicleSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Enter a vehicle registration.' });

  /* With or without the plate's spaces; the token carries the plate as the table spells it. */
  const registration = await activeVehicle(parsed.data.registration);
  if (!registration) {
    return res.status(400).json({ error: 'That registration is not linked to your account. Check the vehicle or call the office.' });
  }

  const claims: AccessTokenClaims = {
    sub: req.auth!.driverId,
    name: req.auth!.name,
    role: req.auth!.role,
    vehicleRegistration: registration,
    vehicleVerified: true,
    sid: req.auth!.sid
  };
  res.json({ accessToken: signAccessToken(claims), registration });
});

const refreshSchema = z.object({ refreshToken: z.string().min(1), expiredAccessToken: z.string().min(1).optional() });

authRouter.post('/refresh', async (req, res) => {
  const parsed = refreshSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Missing refresh token.' });

  let claims: { sub: string; sid: string };
  try {
    claims = verifyRefreshToken(parsed.data.refreshToken);
  } catch {
    return res.status(401).json({ error: 'Session expired. Please sign in again.' });
  }

  const valid = await isRefreshSessionValid(claims.sid, parsed.data.refreshToken);
  if (!valid) return res.status(401).json({ error: 'Session expired. Please sign in again.' });

  const driver = await getDriverById(claims.sub);
  if (!driver || !driver.active) return res.status(401).json({ error: 'Account is no longer active.' });
  /* Ops v192.11: a worker's view stays a view, read-only, until its hour is up. */
  const view = await viewOf(claims.sid);
  if (view) {
    return res.json({ accessToken: signAccessToken({ sub: driver.id, name: driver.name, role: driver.role, vehicleVerified: true,
      sid: claims.sid, viewBy: view.byName }) });
  }

  // Carry forward vehicle-verification state from the (possibly expired) access token the client held,
  // rather than forcing re-verification every 15 minutes.
  let vehicleRegistration: string | undefined;
  let vehicleVerified = driver.role !== 'driver';
  if (parsed.data.expiredAccessToken) {
    try {
      const prior = verifyAccessToken(parsed.data.expiredAccessToken, { ignoreExpiration: true });
      if (prior.sub === driver.id) {
        vehicleRegistration = prior.vehicleRegistration;
        vehicleVerified = !!prior.vehicleVerified;
      }
    } catch {
      // fall through with defaults
    }
  }

  const accessToken = signAccessToken({
    sub: driver.id,
    name: driver.name,
    role: driver.role,
    vehicleRegistration,
    vehicleVerified,
    sid: claims.sid
  });
  res.json({ accessToken });
});

/* Ops v192.11: what this session is — a Management passkey still covering routine work, or a worker's view. */
authRouter.get('/session', requireAuth, async (req, res) => {
  const [until, view] = await Promise.all([sessionTrustedUntil(req.auth!.sid), viewOf(req.auth!.sid)]);
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    passkeyUntil: until ? until.toISOString() : null,
    view: view ? { by: view.byName, until: view.until.toISOString() } : null
  });
});

authRouter.post('/logout', async (req, res) => {
  const parsed = refreshSchema.pick({ refreshToken: true }).safeParse(req.body);
  if (parsed.success) {
    try {
      const claims = verifyRefreshToken(parsed.data.refreshToken);
      await revokeRefreshSession(claims.sid);
    } catch {
      // already invalid — nothing to revoke
    }
  }
  res.status(204).end();
});

/* ── v136: before first use, their own email, and a forgotten password reset by it ─────────────────────
   As in Puriflow Ops (the owner, 18 October). The code goes to the login's own address from the app's mailbox,
   is kept only as a hash, works for 30 minutes and five tries, and once. Asking reads the same whoever is asked
   about. The new password ends every session, and the office is told. */
async function firstUse(driverId: string) {
  const { rows: [d] } = await pool.query<{ email: string | null; role: string }>('select email, role from drivers where id = $1', [driverId]);
  return { undertaking: await undertakingNeeded(driverId), email: !d?.email, emailRequired: d?.role === 'management' };
}
authRouter.get('/first-use', requireAuth, async (req, res) => {
  res.json({ firstUse: await firstUse(req.auth!.driverId) });
});

const looksLikeEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
authRouter.post('/email', requireAuth, async (req, res) => {
  const email = String(req.body?.email ?? '').trim().toLowerCase();
  if (!looksLikeEmail(email) || email.length > 160) return res.status(400).json({ error: 'That is not an email address.' });
  try {
    await pool.query('update drivers set email = $2 where id = $1', [req.auth!.driverId, email]);
  } catch (err) {
    if ((err as { code?: string }).code === '23505') return res.status(409).json({ error: 'Another login already uses that email.' });
    throw err;
  }
  res.json({ email });
});

const RESET_MINUTES = 30;
const RESET_TRIES = 5;
const codeHash = (driverId: string, code: string) => crypto.createHash('sha256').update(`${driverId}:${code}`).digest('hex');
const SAID = 'If that login has an email address, a code is on its way to it. No email? A manager resets the password in Settings → Team logins.';

authRouter.post('/forgot', async (req, res) => {
  const loginCode = String(req.body?.loginCode ?? '').trim();
  if (!loginCode) return res.status(400).json({ error: 'Enter your login code.' });
  const driver = await findActiveDriverByLoginCode(loginCode);
  const said = { said: SAID };
  if (!driver) return res.json(said);
  const { rows: [d] } = await pool.query<{ email: string | null }>('select email from drivers where id = $1', [driver.id]);
  if (!d?.email) return res.json(said);
  const { rows: [recent] } = await pool.query<{ n: string }>(
    `select count(*)::text as n from password_resets where driver_id = $1 and created_at > now() - interval '1 hour'`, [driver.id]);
  if (Number(recent?.n ?? 0) >= 3) return res.json(said);
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  await pool.query(`update password_resets set used_at = now() where driver_id = $1 and used_at is null`, [driver.id]);
  await pool.query(`insert into password_resets (driver_id, code_hash, expires_at) values ($1, $2, now() + make_interval(mins => $3))`,
    [driver.id, codeHash(driver.id, code), RESET_MINUTES]);
  /* Not waited for: the answer takes as long whether or not a code went. */
  void getEmailProvider().send(d.email, 'Your Puriflow Driver App reset code',
    [`Hi ${driver.name.split(' ')[0]},`, '', `Your code to reset your Driver App password: ${code}`, '',
      `It works for ${RESET_MINUTES} minutes. Didn't ask for it? Ignore this email: your password stays as it is.`, '', 'Puriflow'].join('\n'))
    .then((r) => { if (!r.ok) console.error(`[forgot] code not sent: ${r.error ?? 'unknown'}`); })
    .catch((e) => console.error(`[forgot] code not sent: ${String(e).slice(0, 200)}`));
  res.json(said);
});

authRouter.post('/forgot/reset', async (req, res) => {
  const loginCode = String(req.body?.loginCode ?? '').trim();
  const code = String(req.body?.code ?? '').trim();
  const next = String(req.body?.next ?? '');
  if (!/^\d{6}$/.test(code)) return res.status(400).json({ error: 'The code is 6 digits.' });
  const wrong = () => res.status(400).json({ error: 'That code is not right, or it has expired. Ask for a new one.' });
  const driver = await findActiveDriverByLoginCode(loginCode);
  if (!driver) return wrong();
  const { rows: [r] } = await pool.query<{ id: string; code_hash: string }>(
    `select id, code_hash from password_resets where driver_id = $1 and used_at is null and expires_at > now() order by created_at desc limit 1`, [driver.id]);
  if (!r) return wrong();
  if (r.code_hash !== codeHash(driver.id, code)) {
    await pool.query(`update password_resets set tries = tries + 1, used_at = case when tries + 1 >= $2 then now() end where id = $1`, [r.id, RESET_TRIES]);
    return wrong();
  }
  const problem = passwordProblem(next, driver.login_code);
  if (problem) return res.status(400).json({ error: problem });
  const hash = await bcrypt.hash(next, 10);
  await pool.query(`update password_resets set used_at = now() where id = $1`, [r.id]);
  await pool.query(`update drivers set password_hash = $2, password_changed_at = now(), password_set_by = id, password_kept_at = null where id = $1`,
    [driver.id, hash]);
  await revokeAllSessionsForDriver(driver.id);
  tellOfficePassword(driver, 'reset by email');
  void reportToOps({ kind: 'password-reset', loginCode: driver.login_code, name: driver.name, role: driver.role, by: `${driver.name} (by email)`,
    at: new Date().toISOString() });
  console.log(`[password] ${driver.login_code} reset their password by email`);
  res.json({ ok: true });
});
