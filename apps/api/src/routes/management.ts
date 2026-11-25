import { Router, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { CONTENT_LABEL_KEYS, FIELD_BRANCHES, deliveryMonth, passwordProblem, type ContentLabelKey } from '@puriflow/shared';
import { listOrdersForCustomer } from '../repo/orders.js';
import { requireAuth, requireRole } from '../auth/middleware.js';
import { listCustomers, patchCustomer } from '../repo/customers.js';
import { propagateQuotaToOpenOrders } from '../services/completion.js';
import { computeDashboardMetrics, currentMonthRange } from '../services/metrics.js';
import { getContentLabels, resetContentLabels, setContentLabel } from '../repo/content.js';
import { listLiveFleet } from '../repo/positions.js';
import { insertAreaAtSeq, listAreas } from '../repo/areas.js';
import { nearestNeighbourInsertSeq } from '@puriflow/shared';
import { pool } from '../db/pool.js';
import { createViewSession, revokeAllSessionsForDriver, revokeSessionsForDevice, sessionTrustedUntil, VIEW_MINUTES } from '../repo/sessions.js';
import { approveDevice, devicesOf, releaseDevice, removeDevice } from '../repo/devices.js';
import { opsEventsUrl, pingOffice, reportToOps } from '../services/opsEvents.js';
import { getDeliveryMedia, getJobCardMedia } from '../repo/deliveries.js';
import { stepUpValid } from '../auth/stepUp.js';
import { erase, EraseRefused } from '../services/erase.js';
import { sealForOffice } from '../services/vault.js';
import { signAccessToken, signRefreshToken } from '../auth/jwt.js';

export const managementRouter = Router();
managementRouter.use(requireAuth);

managementRouter.get('/customers', requireRole('management'), async (_req, res) => {
  res.json({ customers: await listCustomers() });
});

const patchSchema = z.object({
  name: z.string().min(1).optional(),
  address: z.string().min(1).optional(),
  area: z.string().min(1).optional(),
  phone: z.string().nullable().optional(),
  email: z.string().nullable().optional(),
  monthlyQuota: z.number().min(0).optional(),
  waterType: z.enum(['mineralised', 'alkaline']).optional(),
  deliveryNotes: z.string().optional()
});

managementRouter.patch('/customers/:id', requireRole('management'), async (req, res) => {
  const parsed = patchSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid request.' });

  const updated = await patchCustomer(req.params.id, parsed.data);
  if (!updated) return res.status(404).json({ error: 'Customer not found.' });

  if (parsed.data.monthlyQuota !== undefined || parsed.data.waterType !== undefined) {
    const waterLabel = updated.waterType === 'mineralised' ? 'Mineralised Water' : 'Alkaline Water';
    await propagateQuotaToOpenOrders(updated.id, `18.9L ${waterLabel}`, updated.monthlyQuota);
  }

  res.json({ customer: updated });
});

/* One customer's orders, as the office sent them — what each is and
   its lines, word for word (v85: Management saw "18.9L" on a customer
   who had ordered 330ml bottles; the card assumed the size). Open ones,
   and those completed in this delivery month. */
managementRouter.get('/customers/:id/orders', requireRole('management'), async (req, res) => {
  const orders = await listOrdersForCustomer(String(req.params.id), deliveryMonth().start);
  res.json({ orders });
});

managementRouter.get('/round-progress', requireRole('management'), async (_req, res) => {
  const { rows } = await pool.query<{ total: string; done: string }>(
    `select count(*)::text as total, count(*) filter (where status = 'completed')::text as done
     from orders where kind = 'rental'`
  );
  res.json({ total: Number(rows[0]?.total ?? 0), done: Number(rows[0]?.done ?? 0) });
});

/* A date the query cannot read is the caller's mistake, answered as one.
   new Date('garbage') is Invalid Date, and Postgres answered that with an
   error the route turned into a 500. */
const aDate = z.string().refine((s) => !Number.isNaN(Date.parse(s)), { message: 'Not a date' });
const metricsQuery = z.object({ from: aDate.optional(), to: aDate.optional() });

managementRouter.get('/metrics/dashboard', requireRole('management'), async (req, res) => {
  const q = metricsQuery.safeParse(req.query);
  if (!q.success) return res.status(400).json({ error: 'from and to must be dates, for example 2026-09-01.' });
  const range = currentMonthRange();
  if (q.data.from) range.from = new Date(q.data.from);
  if (q.data.to) range.to = new Date(q.data.to);
  if (range.from > range.to) return res.status(400).json({ error: 'from must come before to.' });
  res.json(await computeDashboardMetrics(range));
});

managementRouter.get('/drivers/positions/live', requireRole('management'), async (_req, res) => {
  res.json({ fleet: await listLiveFleet() });
});

managementRouter.get('/areas', async (_req, res) => {
  res.json({ areas: await listAreas() });
});

const newAreaSchema = z.object({ name: z.string().min(1), lat: z.number(), lng: z.number() });

managementRouter.post('/areas', requireRole('management'), async (req, res) => {
  const parsed = newAreaSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Expected { name, lat, lng }.' });
  const areas = await listAreas();
  if (areas.some((a) => a.name === parsed.data.name)) {
    return res.status(409).json({ error: 'An area with that name already exists.' });
  }
  const depot = areas[0] ?? { lat: -25.995, lng: 27.99 };
  const seq = nearestNeighbourInsertSeq(depot, areas, parsed.data);
  await insertAreaAtSeq(parsed.data, seq);
  res.status(201).json({ areas: await listAreas() });
});

// Content labels: readable by any signed-in role (drivers render them), writable by management only.
managementRouter.get('/content-labels', async (_req, res) => {
  res.json({ labels: await getContentLabels() });
});

const labelsSchema = z.record(z.string(), z.string());

managementRouter.put('/content-labels', requireRole('management'), async (req, res) => {
  const parsed = labelsSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Expected a map of label key to value.' });
  for (const [key, value] of Object.entries(parsed.data)) {
    if (!(CONTENT_LABEL_KEYS as readonly string[]).includes(key)) continue;
    await setContentLabel(key as ContentLabelKey, value, req.auth!.driverId);
  }
  res.json({ labels: await getContentLabels() });
});

managementRouter.post('/content-labels/reset', requireRole('management'), async (_req, res) => {
  await resetContentLabels();
  res.status(204).end();
});

/* ── Settings → Passwords ─────────────────────────────────────────────
   Management can see WHO has an account and WHEN their password last
   changed. It cannot see the password, and neither can anything else,
   because only a bcrypt hash is stored and a hash does not reverse.
   That is the whole point of storing it that way.

   What management can do is SET a new one and read it once, at the
   moment of setting, in the response to that request. It is never
   written to a log, never returned by any other endpoint, and cannot be
   fetched again — if it is lost before it reaches the worker, it gets
   reset again.

   Two gates, because this hands out working credentials:
     · the caller must already be signed in as management, and
     · they must enter the authorisation code, which is checked
       server-side. A frontend-only prompt would be a decoration.
*/
/* The authorisation code. On a live system it comes only from Render
   (MGMT_SECONDARY_PASSWORD): a default written in the code is a code
   everyone who can read the repository knows. With none set there, resets
   are refused and say which setting is missing. The test copy keeps 13100.
   Compared without regard to capitals, spaces or dashes — "ab12 cd34" is
   what a phone keyboard produces for AB12-CD34. Render marks every
   service it runs with RENDER=true; NODE_ENV is not set there, because
   it would stop the build installing the compiler. */
const IS_LIVE = process.env.NODE_ENV === 'production' || process.env.RENDER === 'true';
const normaliseCode = (v: unknown) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const RESET_CODE = normaliseCode(process.env.MGMT_SECONDARY_PASSWORD) || (IS_LIVE ? '' : '13100');

/* Five wrong in a row lock resets for that manager for fifteen minutes:
   the code is short enough to type, so it must not be short enough to
   guess. Kept in memory — a restart clears it, which a deploy is. */
const WRONG_LIMIT = 5;
const LOCK_MS = 15 * 60_000;
const wrongTries = new Map<string, { n: number; until: number }>();

type CodeCheck = { ok: true } | { ok: false; status: number; error: string; code?: string };

/**
 * Ops v192.11 (the owner, 2 November: "Passkey"): routine Team logins work — unlock, a password reset, adding,
 * renaming or switching a login, releasing a phone, opening a worker's view, a passkey of one's own added or taken
 * off — needs no code while this session's sign-in passkey still covers it (12 hours, or until sign-out;
 * repo/sessions.ts). Otherwise the code or a passkey's key, as before. Nothing typed is not a wrong code: it is
 * not counted towards the lock. Erase and marking the owner's login still ask every time (checkCode).
 */
export async function routineCheck(req: { auth?: { driverId: string; sid?: string; viewBy?: string } }, supplied: unknown): Promise<CodeCheck> {
  if (!req.auth?.viewBy && (await sessionTrustedUntil(req.auth?.sid))) return { ok: true };
  if (supplied === undefined || supplied === null || String(supplied).trim() === '') {
    return { ok: false, status: 403, error: 'Confirm with your passkey, or type the authorisation code.', code: 'confirm_again' };
  }
  return checkCode(req.auth!.driverId, supplied);
}
const refuse = (res: { status: (n: number) => { json: (b: unknown) => unknown } }, c: { status: number; error: string; code?: string }) =>
  res.status(c.status).json({ error: c.error, ...(c.code ? { code: c.code } : {}) });
/* v136: a passkey confirmed on the manager's own device (routes/passkeys.ts) stands in for the code, for five minutes. */
export function checkCode(managerId: string, supplied: unknown): CodeCheck {
  if (stepUpValid(managerId, supplied)) return { ok: true };
  if (!RESET_CODE) {
    return { ok: false, status: 503, error: 'Password resets are switched off: set MGMT_SECONDARY_PASSWORD (the authorisation code) on the Driver App in Render.' };
  }
  const now = Date.now();
  const rec = wrongTries.get(managerId);
  if (rec && rec.until > now) {
    const mins = Math.ceil((rec.until - now) / 60_000);
    return { ok: false, status: 429, error: `Too many wrong authorisation codes. Resets are locked for ${mins} more minute${mins === 1 ? '' : 's'}.` };
  }
  const a = Buffer.from(normaliseCode(supplied));
  const b = Buffer.from(RESET_CODE);
  if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
    wrongTries.delete(managerId);
    return { ok: true };
  }
  /* A lock that has run out starts the count again. */
  const n = (rec && rec.until && rec.until <= now ? 0 : rec?.n ?? 0) + 1;
  const locks = n >= WRONG_LIMIT;
  wrongTries.set(managerId, { n, until: locks ? now + LOCK_MS : 0 });
  return {
    ok: false,
    status: 403,
    error: locks
      ? 'That authorisation code is not correct. That was the fifth wrong one: resets are locked for 15 minutes.'
      : 'That authorisation code is not correct.'
  };
}

/* ── v140: the owner's Team logins ──────────────────────────────────
   The owner, 19 October: "I am the only one permitted to change and edit
   passwords." The owner's login is marked once: unlocked with the
   authorisation code, "This is my login". From then on only that login
   adds, renames, switches off, resets or deletes; the others see the list.
   Until one is marked, Team logins work as before, so nobody is locked out. */
async function ownerId(): Promise<string | null> {
  const { rows } = await pool.query<{ id: string }>('select id from drivers where is_owner and erased_at is null limit 1');
  return rows[0]?.id ?? null;
}
async function ownerRefusal(driverId: string): Promise<string | null> {
  const owner = await ownerId();
  return owner && owner !== driverId ? 'Only the owner changes Team logins.' : null;
}

managementRouter.post('/owner/claim', requireRole('management'), async (req, res) => {
  const check = checkCode(req.auth!.driverId, req.body?.secondaryPassword);
  if (!check.ok) return res.status(check.status).json({ error: check.error });
  if (await ownerId()) return res.status(409).json({ error: 'The owner\'s login is already marked.' });
  const { rows } = await pool.query<{ name: string; login_code: string; role: string }>(
    `update drivers set is_owner = true where id = $1 and erased_at is null returning name, login_code, role`, [req.auth!.driverId]);
  if (!rows[0]) return res.status(404).json({ error: 'No such login.' });
  void reportToOps({ kind: 'login-change', action: 'owner-marked', loginCode: rows[0].login_code, name: rows[0].name, role: rows[0].role,
    by: req.auth!.name, at: new Date().toISOString() });
  res.json({ owner: { marked: true, isMe: true } });
});

/* Delete a switched-off login permanently (the owner, 19 October: "always everything"): the login and every record of its
   own, here and in the office. One that delivered or signed a job card for a customer who stays is retired instead: its
   name stays on those signed records, as signed (services/erase.ts). */
async function eraseCheck(req: { auth?: { driverId: string } | null; params: { id?: string }; body?: { secondaryPassword?: unknown } }) {
  const refusal = await ownerRefusal(req.auth!.driverId);
  const owner = await ownerId();
  if (refusal || !owner) return { status: 403, error: 'Only the owner deletes logins. Mark your login as the owner\'s first.' };
  const check = checkCode(req.auth!.driverId, req.body?.secondaryPassword);
  if (!check.ok) return { status: check.status, error: check.error };
  const { rows: [who] } = await pool.query<{ id: string; name: string; login_code: string; role: string; active: boolean }>(
    'select id, name, login_code, role, active from drivers where id = $1 and erased_at is null', [req.params.id]);
  if (!who) return { status: 404, error: 'No such login.' };
  if (who.id === req.auth!.driverId) return { status: 400, error: 'You cannot delete your own login.' };
  if (who.active) return { status: 400, error: `Switch ${who.name} off first.` };
  return { who };
}
managementRouter.post('/logins/:id/erase/check', requireRole('management'), async (req, res) => {
  const c = await eraseCheck(req);
  if (!('who' in c) || !c.who) return res.status(c.status!).json({ error: c.error });
  try {
    const out = await erase({ customers: [], references: [], drivers: [c.who.id] }, true);
    res.json({ name: c.who.name, erased: out.erased });
  } catch (e) {
    if (e instanceof EraseRefused) return res.status(400).json({ error: e.message });
    throw e;
  }
});
managementRouter.post('/logins/:id/erase', requireRole('management'), async (req, res) => {
  const c = await eraseCheck(req);
  if (!('who' in c) || !c.who) return res.status(c.status!).json({ error: c.error });
  try {
    const out = await erase({ customers: [], references: [], drivers: [c.who.id] }, false);
    void reportToOps({ kind: 'login-change', action: 'erased', loginCode: c.who.login_code, name: c.who.name, role: c.who.role, driverId: c.who.id,
      by: req.auth!.name, at: new Date().toISOString() });
    console.log(`[erase] ${c.who.login_code} deleted by ${req.auth!.name}:`, JSON.stringify(out.erased));
    res.json({ name: c.who.name, erased: out.erased });
  } catch (e) {
    if (e instanceof EraseRefused) return res.status(400).json({ error: e.message });
    throw e;
  }
});

/** Roster. Never includes a password or a hash. */
managementRouter.get('/passwords', requireRole('management'), async (_req, res) => {
  const { rows } = await pool.query<{
    id: string; name: string; login_code: string; role: string; active: boolean;
    password_changed_at: Date | null; set_by_name: string | null; chose_own: boolean; password_kept_at: Date | null; branch: string | null;
    phones: number;
  }>(
    `select d.id, d.name, d.login_code, d.role, d.active, d.password_changed_at, d.password_kept_at, d.branch,
            (select count(*)::int from push_subscriptions p where p.driver_id = d.id) as phones,
            s.name as set_by_name, coalesce(d.password_set_by = d.id, false) as chose_own
     from drivers d
     left join drivers s on s.id = d.password_set_by
     where d.erased_at is null
     order by case d.role when 'management' then 0 when 'driver' then 1 else 2 end, d.name`
  );
  const owner = await ownerId();
  /* 25 October: the phone holding each driver's or technician's login, for Release (repo/devices.ts). */
  const held = await devicesOf(rows.map((r) => r.id));
  res.json({
    /* v140: who the owner is, if marked; only the owner changes Team logins once one is. */
    owner: { marked: !!owner, isMe: owner === _req.auth!.driverId },
    workers: rows.map((r) => ({
      id: r.id,
      isOwner: r.id === owner,
      name: r.name,
      loginCode: r.login_code,
      role: r.role,
      active: r.active,
      /* A constant, not the real length — a mask that leaked how many
         characters to guess would be worse than no mask. */
      masked: '*****',
      passwordChangedAt: r.password_changed_at,
      setBy: r.set_by_name,
      /* True once the worker has chosen their own; until then they are
         asked to at their next sign-in. */
      choseOwn: r.chose_own,
      /* v92: kept the one they were given at their first sign-in. */
      keptAt: r.password_kept_at,
      /* v113 (CHAT-01): their home branch, for the team chat. */
      branch: r.branch ?? null,
      /* v132: how many phones have notifications on for them (0: new jobs reach nobody's pocket). */
      phones: r.phones ?? 0,
      /* 25 October: the phone that holds the login (drivers and technicians), or none yet — the first approved device,
         for a screen from before V91-DEV1. */
      device: (() => { const d = (held.get(r.id) ?? []).find((x) => x.approvedAt); return d ? { name: d.deviceName, since: d.heldSince.toISOString() } : null; })(),
      /* V91-DEV1: every device the login is used on — approved (signs in) or waiting for Management's yes. */
      devices: (held.get(r.id) ?? []).map((d) => ({ id: d.id, name: d.deviceName, since: (d.approvedAt ?? d.heldSince).toISOString(), lastSeen: d.lastSeenAt.toISOString(),
        approved: !!d.approvedAt, approvedAt: d.approvedAt?.toISOString() ?? null, approvedBy: d.approvedBy }))
    })),
    branches: FIELD_BRANCHES,
    /* Said by the server so the UI cannot promise something the storage
       cannot deliver. */
    canReveal: false,
    note: 'Passwords are stored as one-way hashes and cannot be displayed. Reset one to set and read a new password once.'
  });
});

const unlockSchema = z.object({ secondaryPassword: z.string().optional() });

/** Checks the authorisation code before the UI offers a reset. */
managementRouter.post('/passwords/unlock', requireRole('management'), async (req, res) => {
  const parsed = unlockSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Enter the authorisation code.' });
  const check = await routineCheck(req, parsed.data.secondaryPassword);
  if (!check.ok) return refuse(res, check);
  res.json({ unlocked: true });
});

const resetSchema = z.object({
  secondaryPassword: z.string().optional(),
  /* Omit to have one generated, which is the safer default. */
  newPassword: z.string().max(72).optional()
});

/**
 * Set a worker's password and return it ONCE. The only moment the
 * plaintext exists anywhere is in this response body.
 */
managementRouter.post('/passwords/:id/reset', requireRole('management'), async (req, res) => {
  const parsed = resetSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid request.' });
  }
  const check = await routineCheck(req, parsed.data.secondaryPassword);
  if (!check.ok) return refuse(res, check);
  const notOwner = await ownerRefusal(req.auth!.driverId);
  if (notOwner) return res.status(403).json({ error: notOwner });

  const { rows: target } = await pool.query<{ id: string; name: string; login_code: string; role: string }>(
    'select id, name, login_code, role from drivers where id = $1 and erased_at is null',
    [req.params.id]
  );
  if (!target[0]) return res.status(404).json({ error: 'No such worker.' });
  /* v161: a password typed here meets the same rule as one the worker chooses (8 at least, none anyone tries first). */
  const typedProblem = parsed.data.newPassword === undefined ? null : passwordProblem(parsed.data.newPassword, target[0].login_code);
  if (typedProblem) return res.status(400).json({ error: typedProblem });

  /* Generated from an unambiguous alphabet — no O/0 or I/l/1, because
     this gets read down a phone line. */
  const generate = () => {
    const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
    return Array.from(crypto.randomFillSync(new Uint32Array(10)))
      .map((n) => alphabet[n % alphabet.length])
      .join('');
  };
  const plaintext = parsed.data.newPassword ?? generate();
  const hash = await bcrypt.hash(plaintext, 10);

  await pool.query(
    `update drivers set password_hash = $2, password_changed_at = now(), password_set_by = $3, password_kept_at = null where id = $1`,
    [target[0].id, hash, req.auth!.driverId]
  );
  /* Every other session for that account stops working immediately —
     a password change that left the old session running would not be
     one. */
  await revokeAllSessionsForDriver(target[0].id);

  /* The owner sees every reset in the office's Notifications, whichever app
     it was made in. The password itself never leaves this response. This
     reset now also survives a restart: the seed no longer writes Render's
     password over it (see upsertLogin in db/seed.ts). */
  void reportToOps({
    kind: 'password-reset',
    loginCode: target[0].login_code,
    name: target[0].name,
    role: target[0].role,
    by: req.auth!.name,
    at: new Date().toISOString()
  });
  /* Ops v192.11: sealed for the owner's password manager (services/vault.ts); without PASSWORD_VAULT_KEY, nothing. */
  const sealedReset = sealForOffice(plaintext);
  if (sealedReset) {
    void reportToOps({ kind: 'password-kept', loginCode: target[0].login_code, name: target[0].name, role: target[0].role, how: 'reset',
      sealed: sealedReset, at: new Date().toISOString() });
  }

  res.json({
    status: 'reset',
    name: target[0].name,
    loginCode: target[0].login_code,
    /* Shown once. Not retrievable again. */
    password: plaintext,
    warning: 'This password is shown once and cannot be retrieved. Give it to the worker now.'
  });
});

/* ── Settings → Team logins (v99, §11) ───────────────────────────────
   The office, 4 October: "add drivers, add technicians, add managers,
   change usernames." Until now a login existed only by being listed in
   the code (packages/shared seed.ts) and a deploy made it. Now a manager
   adds one here, renames it (the name, or the login code it signs in
   with), or switches it off and on — each behind the same authorisation
   code as a password reset, checked here on the server.

   A login made or edited here is marked managed_in_app_at, and the seed
   that runs at every start leaves its name and code as the app has them.
   Every change is told to the office's Notifications (Senior Managers). */
const LOGIN_CODE = /^[A-Z0-9]{3,20}$/;
const loginCode = z.string().transform((v) => v.trim().toUpperCase().replace(/\s+/g, ''))
  .refine((v) => LOGIN_CODE.test(v), 'A login code is 3 to 20 letters and digits, like PDR1800.');
const personName = z.string().trim().min(1, 'Give their name.').max(80);
const generatePassword = () => {
  /* No O/0 or I/l/1: this gets read down a phone line. */
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  return Array.from(crypto.randomFillSync(new Uint32Array(10))).map((n) => alphabet[n % alphabet.length]).join('');
};

const addLoginSchema = z.object({
  secondaryPassword: z.string().optional(),
  name: personName,
  role: z.enum(['driver', 'technician', 'management', 'coordinator', 'workshop']),
  loginCode
});

managementRouter.post('/logins', requireRole('management'), async (req, res) => {
  const parsed = addLoginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid request.' });
  const check = await routineCheck(req, parsed.data.secondaryPassword);
  if (!check.ok) return refuse(res, check);
  const notOwner = await ownerRefusal(req.auth!.driverId);
  if (notOwner) return res.status(403).json({ error: notOwner });

  const { name, role, loginCode: code } = parsed.data;
  const password = generatePassword();
  const hash = await bcrypt.hash(password, 10);
  /* The employee number is the record's own key; the office never sees it. */
  const employeeNo = `APP-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  try {
    const { rows } = await pool.query<{ id: string }>(
      `insert into drivers (name, employee_no, login_code, password_hash, role, active, password_changed_at, password_set_by, managed_in_app_at)
       values ($1, $2, $3, $4, $5, true, now(), $6, now()) returning id`,
      [name, employeeNo, code, hash, role, req.auth!.driverId]
    );
    void reportToOps({ kind: 'login-change', action: 'created', loginCode: code, name, role, by: req.auth!.name, at: new Date().toISOString() });
    /* Ops v192.11: the first password, sealed for the owner's password manager. */
    const sealedNew = sealForOffice(password);
    if (sealedNew) void reportToOps({ kind: 'password-kept', loginCode: code, name, role, how: 'given', sealed: sealedNew, at: new Date().toISOString() });
    res.status(201).json({
      id: rows[0].id, name, loginCode: code, role,
      /* Shown once. Not retrievable again. They choose their own at first sign-in. */
      password,
      warning: 'This password is shown once and cannot be retrieved. Give it to the person now.'
    });
  } catch (err) {
    if ((err as { code?: string }).code === '23505') return res.status(409).json({ error: `${code} is already a login. Choose another code.` });
    throw err;
  }
});

const editLoginSchema = z.object({
  secondaryPassword: z.string().optional(),
  name: personName.optional(),
  loginCode: loginCode.optional(),
  active: z.boolean().optional(),
  /* v113 (CHAT-01): the home branch; null takes it away. */
  branch: z.enum(FIELD_BRANCHES).nullable().optional()
});

managementRouter.patch('/logins/:id', requireRole('management'), async (req, res) => {
  const parsed = editLoginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid request.' });
  const check = await routineCheck(req, parsed.data.secondaryPassword);
  if (!check.ok) return refuse(res, check);
  const notOwner = await ownerRefusal(req.auth!.driverId);
  if (notOwner) return res.status(403).json({ error: notOwner });

  const { rows: found } = await pool.query<{ id: string; name: string; login_code: string; role: string; active: boolean; branch: string | null }>(
    'select id, name, login_code, role, active, branch from drivers where id = $1 and erased_at is null', [req.params.id]);
  const before = found[0];
  if (!before) return res.status(404).json({ error: 'No such login.' });
  const next = {
    name: parsed.data.name ?? before.name,
    loginCode: parsed.data.loginCode ?? before.login_code,
    active: parsed.data.active ?? before.active,
    branch: parsed.data.branch === undefined ? before.branch : parsed.data.branch
  };
  /* Two guards against locking the business out of its own app. */
  if (!next.active && before.id === req.auth!.driverId) {
    return res.status(400).json({ error: 'You cannot switch off your own login. Ask another manager.' });
  }
  if (!next.active && before.active && before.role === 'management') {
    const { rows: left } = await pool.query<{ n: string }>(
      `select count(*)::text as n from drivers where role = 'management' and active and id <> $1`, [before.id]);
    if (Number(left[0]?.n ?? 0) === 0) return res.status(400).json({ error: 'That is the last management login. Add another first.' });
  }
  if (next.name === before.name && next.loginCode === before.login_code && next.active === before.active && next.branch === before.branch) {
    return res.json({ id: before.id, name: before.name, loginCode: before.login_code, role: before.role, active: before.active, branch: before.branch, changed: false });
  }
  try {
    await pool.query(
      'update drivers set name = $2, login_code = $3, active = $4, branch = $5, managed_in_app_at = now() where id = $1',
      [before.id, next.name, next.loginCode, next.active, next.branch]
    );
  } catch (err) {
    if ((err as { code?: string }).code === '23505') return res.status(409).json({ error: `${next.loginCode} is already a login. Choose another code.` });
    throw err;
  }
  /* Switched off: signed out everywhere at once. */
  if (!next.active && before.active) await revokeAllSessionsForDriver(before.id);
  const at = new Date().toISOString();
  if (next.active !== before.active) {
    void reportToOps({ kind: 'login-change', action: next.active ? 'switched-on' : 'switched-off', loginCode: next.loginCode,
      name: next.name, role: before.role, by: req.auth!.name, at });
  }
  if (next.name !== before.name || next.loginCode !== before.login_code) {
    void reportToOps({ kind: 'login-change', action: 'renamed', loginCode: next.loginCode, previousLoginCode: before.login_code,
      name: next.name, previousName: before.name, role: before.role, by: req.auth!.name, at });
  }
  res.json({ id: before.id, name: next.name, loginCode: next.loginCode, role: before.role, active: next.active, branch: next.branch, changed: true });
});

/* ── Ops v192.11: a worker's view (the owner, 2 November: "opening workers view"; q189-driver-login: Management
   opens the worker's view on an office device, logged) ─────────────────────────────────────────────────────────
   A session of its own as the worker, for an hour, that only reads: the server refuses every change from it
   (auth/middleware.ts), so nothing is ever recorded in the worker's name. It never signs the worker out and never
   touches the phone that holds their login. Who opened it is kept on the session (Management's history says "view
   opened by …") and the office is told. Drivers, technicians, the Warehouse coordinator and the Workshop. */
const VIEW_ROLES = new Set(['driver', 'technician', 'coordinator', 'workshop']);
managementRouter.post('/logins/:id/view', requireRole('management'), async (req, res) => {
  if (req.auth!.viewBy) return res.status(403).json({ error: 'Close this view first.', code: 'view_only' });
  const check = await routineCheck(req, req.body?.secondaryPassword);
  if (!check.ok) return refuse(res, check);
  const { rows: [w] } = await pool.query<{ id: string; name: string; login_code: string; role: string; active: boolean }>(
    'select id, name, login_code, role, active from drivers where id = $1 and erased_at is null', [req.params.id]);
  if (!w) return res.status(404).json({ error: 'No such login.' });
  if (!VIEW_ROLES.has(w.role)) return res.status(400).json({ error: 'Only a driver\'s, technician\'s, Warehouse coordinator\'s or Workshop login opens as a view.' });
  if (!w.active) return res.status(400).json({ error: `${w.name} is switched off.` });
  const sessionId = crypto.randomUUID();
  const refreshToken = signRefreshToken(w.id, sessionId);
  const until = await createViewSession(sessionId, w.id, refreshToken, { id: req.auth!.driverId, name: req.auth!.name });
  const accessToken = signAccessToken({ sub: w.id, name: w.name, role: w.role as never, vehicleVerified: true, sid: sessionId, viewBy: req.auth!.name });
  void reportToOps({ kind: 'login-change', action: 'view-opened', loginCode: w.login_code, name: w.name, role: w.role,
    by: req.auth!.name, at: new Date().toISOString() });
  console.log(`[team-logins] ${req.auth!.name} opened ${w.login_code}'s view (read-only, ${VIEW_MINUTES} minutes)`);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ accessToken, refreshToken, driver: { id: w.id, name: w.name, role: w.role }, view: { by: req.auth!.name, until: until.toISOString() } });
});

/* ── 25 October: the phone holding a driver's or technician's login let go (repo/devices.ts) ────────────────
   With the authorisation code or a passkey, by the owner once one is marked, as every other change here. The
   phone that held it is signed out; the next phone to sign in takes the login; the office is told. */
managementRouter.post('/logins/:id/device/release', requireRole('management'), async (req, res) => {
  const check = await routineCheck(req, req.body?.secondaryPassword);
  if (!check.ok) return refuse(res, check);
  const notOwner = await ownerRefusal(req.auth!.driverId);
  if (notOwner) return res.status(403).json({ error: notOwner });
  const { rows: [w] } = await pool.query<{ id: string; name: string; login_code: string; role: string }>(
    'select id, name, login_code, role from drivers where id = $1 and erased_at is null', [req.params.id]);
  if (!w) return res.status(404).json({ error: 'No such login.' });
  const released = await releaseDevice(w.id);
  if (!released) return res.status(404).json({ error: `${w.name} is not on a phone yet.` });
  await revokeAllSessionsForDriver(w.id);
  void reportToOps({ kind: 'login-change', action: 'device-released', loginCode: w.login_code, name: w.name, role: w.role,
    by: req.auth!.name, at: new Date().toISOString() });
  console.log(`[team-logins] ${req.auth!.name} released ${w.login_code}'s phone (${released.deviceName || 'unnamed'})`);
  res.json({ released: true, name: w.name });
});

/* ── V91-DEV1 (the owner, 24 November 2026): approve or remove one device of a driver's or technician's login ──────
   With the authorisation code or a passkey, by the owner once one is marked, as every other change here. Approving a
   waiting device lets it sign in and signs nobody out; removing one signs out that device only (its sessions), and it
   asks again if it signs in later. The office is told. */
async function deviceChange(req: Request, res: Response, change: 'approve' | 'remove') {
  const check = await routineCheck(req, req.body?.secondaryPassword);
  if (!check.ok) return refuse(res, check);
  const notOwner = await ownerRefusal(req.auth!.driverId);
  if (notOwner) return res.status(403).json({ error: notOwner });
  const { rows: [w] } = await pool.query<{ id: string; name: string; login_code: string; role: string }>(
    'select id, name, login_code, role from drivers where id = $1 and erased_at is null', [req.params.id]);
  if (!w) return res.status(404).json({ error: 'No such login.' });
  const rowId = String(req.params.device ?? '');
  const d = change === 'approve' ? await approveDevice(w.id, rowId, req.auth!.name) : await removeDevice(w.id, rowId);
  if (!d) return res.status(404).json({ error: `That device is no longer on ${w.name}'s login.` });
  if (change === 'remove') await revokeSessionsForDevice(w.id, d.deviceId);
  void reportToOps({ kind: 'login-change', action: change === 'approve' ? 'device-approved' : 'device-removed', loginCode: w.login_code, name: w.name, role: w.role,
    by: `${req.auth!.name} (${d.deviceName || 'a device'})`, at: new Date().toISOString() });
  console.log(`[team-logins] ${req.auth!.name} ${change === 'approve' ? 'approved' : 'removed'} ${w.login_code}'s device (${d.deviceName || 'unnamed'})`);
  res.json({ ok: true, name: w.name, device: { id: d.id, name: d.deviceName } });
}
managementRouter.post('/logins/:id/devices/:device/approve', requireRole('management'), (req, res) => deviceChange(req, res, 'approve'));
managementRouter.post('/logins/:id/devices/:device/remove', requireRole('management'), (req, res) => deviceChange(req, res, 'remove'));

/**
 * Proof of delivery, served as an image.
 *
 * The signatures and the photo used to sit on the delivery row as
 * base64 text, which meant reading a delivery to count bottles dragged
 * the images along and every backup carried them forever. They now
 * live in delivery_media as bytes, and this is how they are looked at.
 *
 * Served with a real content type rather than as a string inside JSON,
 * so the browser caches it — and because a delivery record is
 * immutable by design, the cache can be told to keep it for good.
 */
const MEDIA_KINDS = ['customer-signature', 'driver-signature', 'technician-signature', 'photo'];

managementRouter.get('/deliveries/:id/media/:kind', requireRole('management'), async (req, res) => {
  const kind = String(req.params.kind);
  if (!MEDIA_KINDS.includes(kind)) {
    return res.status(404).json({ error: 'No such kind of proof.' });
  }
  const media = await getDeliveryMedia(String(req.params.id), kind);
  if (!media) return res.status(404).json({ error: 'Nothing recorded for that delivery.' });

  res.setHeader('Content-Type', media.contentType);
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.setHeader('Content-Length', String(media.bytes.length));
  /* Never inline: a stored image rendered in the page's own origin is
     a stored-XSS vector if anything but a real PNG ever got in. */
  res.setHeader('Content-Disposition', 'inline; filename="proof"');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.end(media.bytes);
});

/** The same, for a technician's job card. */
managementRouter.get('/job-cards/:id/media/:kind', requireRole('management'), async (req, res) => {
  const kind = String(req.params.kind);
  if (!MEDIA_KINDS.includes(kind)) {
    return res.status(404).json({ error: 'No such kind of proof.' });
  }
  const media = await getJobCardMedia(String(req.params.id), kind);
  if (!media) return res.status(404).json({ error: 'Nothing recorded for that job card.' });

  res.setHeader('Content-Type', media.contentType);
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.setHeader('Content-Length', String(media.bytes.length));
  res.setHeader('Content-Disposition', 'inline; filename="proof"');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.end(media.bytes);
});

/* ── The office link, for the management login ───────────────────────
   What the last sends to the office said, and a button to test the link
   now. Completions go to the office as fulfilments; counts, the day and
   password resets go as events. Each keeps its own attempt log. */
managementRouter.get('/office-link/status', requireRole('management'), async (_req, res) => {
  const url = opsEventsUrl();
  const host = (() => { try { return url ? new URL(url).host : null; } catch { return url; } })();
  const { rows: attempts } = await pool.query<{ external_reference: string; attempted_at: string; success: boolean; response_status: number | null; error: string | null }>(
    'select external_reference, attempted_at, success, response_status, error from ops_fulfillment_attempts order by attempted_at desc limit 5'
  );
  const { rows: events } = await pool.query<{ kind: string; created_at: string; delivered_at: string | null; attempts: number; last_error: string | null }>(
    'select kind, created_at, delivered_at, attempts, last_error from ops_events order by created_at desc limit 5'
  );
  res.json({
    configured: !!(url && process.env.OPS_CALLBACK_SIGNING_SECRET),
    host,
    attempts: attempts.map((a) => ({ reference: a.external_reference, at: a.attempted_at, ok: a.success, status: a.response_status, error: a.error })),
    events: events.map((e) => ({ kind: e.kind, at: e.created_at, deliveredAt: e.delivered_at, attempts: e.attempts, error: e.last_error }))
  });
});

managementRouter.post('/office-link/check', requireRole('management'), async (_req, res) => {
  res.json(await pingOffice());
});

/* ══════════════════════════════════════════════════════════════════
   v113 (DRV-11) — WHO DID WHAT, AND WHEN THEY SIGNED IN

   Management's history of the field team, read from what is already kept —
   nothing is copied or recorded twice:
     work      every delivery signed (what went out and came back) and every
               job card closed (check-in, check-out, hours), per person;
     sign-ins  each sign-in (one session per sign-in: refresh_sessions) and
               each refused attempt (login_failures), per person.
   A window of days (Johannesburg): today, this week, this month, or from/to.
   ══════════════════════════════════════════════════════════════════ */
const historyQuery = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  person: z.string().uuid().optional()
});

managementRouter.get('/mgmt/history', requireRole('management'), async (req, res) => {
  const parsed = historyQuery.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: 'Give the days as from=YYYY-MM-DD&to=YYYY-MM-DD.' });
  const { from, to, person } = parsed.data;
  if (from > to) return res.status(400).json({ error: 'The first day is after the last.' });
  /* Johannesburg midnight to midnight (UTC+2, no daylight saving). */
  const start = new Date(`${from}T00:00:00+02:00`);
  const end = new Date(new Date(`${to}T00:00:00+02:00`).getTime() + 24 * 3600 * 1000);
  const who = person ?? null;

  const [deliveries, jobs, signins, refused, people] = await Promise.all([
    pool.query(
      `select d.completed_at as at, d.driver_id as person_id, o.reference, o.type_label, o.kind, o.category,
              c.name as customer, c.area, d.bottles_delivered, d.bottles_collected, d.vehicle_registration,
              (select count(*)::int from order_items oi where oi.order_id = o.id) as lines
         from deliveries d join orders o on o.id = d.order_id join customers c on c.id = o.customer_id
        where d.completed_at >= $1 and d.completed_at < $2 and ($3::uuid is null or d.driver_id = $3)
        order by d.completed_at desc limit 1000`,
      [start, end, who]
    ),
    pool.query(
      `select coalesce(jc.closed_at, jc.check_out_at) as at, jc.technician_id as person_id, o.reference, o.type_label, o.category,
              c.name as customer, c.area, jc.job_card_no, jc.check_in_at, jc.check_out_at, jc.total_hours, jc.status
         from job_cards jc join orders o on o.id = jc.order_id join customers c on c.id = o.customer_id
        where jc.status = 'closed' and coalesce(jc.closed_at, jc.check_out_at) >= $1 and coalesce(jc.closed_at, jc.check_out_at) < $2
          and ($3::uuid is null or jc.technician_id = $3)
        order by 1 desc limit 1000`,
      [start, end, who]
    ),
    pool.query(
      `select s.created_at as at, s.driver_id as person_id, s.view_by_name from refresh_sessions s
        where s.created_at >= $1 and s.created_at < $2 and ($3::uuid is null or s.driver_id = $3)
        order by s.created_at desc limit 2000`,
      [start, end, who]
    ),
    pool.query(
      `select f.occurred_at as at, f.driver_id as person_id from login_failures f
        where f.driver_id is not null and f.occurred_at >= $1 and f.occurred_at < $2 and ($3::uuid is null or f.driver_id = $3)
        order by f.occurred_at desc limit 2000`,
      [start, end, who]
    ),
    pool.query(`select id, name, role from drivers where role in ('driver', 'technician', 'coordinator', 'workshop') order by role, name`)
  ]);
  const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
  res.json({
    from, to,
    people: people.rows.map((p) => ({ id: p.id, name: p.name, role: p.role })),
    work: [
      ...deliveries.rows.map((r) => ({ kind: 'delivery', at: iso(r.at), personId: r.person_id, reference: r.reference, typeLabel: r.type_label,
        customer: r.customer, area: r.area, delivered: r.bottles_delivered, collected: r.bottles_collected, lines: r.lines,
        vehicle: r.vehicle_registration ?? null })),
      ...jobs.rows.map((r) => ({ kind: 'job-card', at: iso(r.at), personId: r.person_id, reference: r.reference, typeLabel: r.type_label,
        customer: r.customer, area: r.area, jobCardNo: r.job_card_no, checkIn: iso(r.check_in_at), checkOut: iso(r.check_out_at),
        hours: r.total_hours == null ? null : Number(r.total_hours) }))
    ].sort((a, b) => String(b.at).localeCompare(String(a.at))),
    signins: [
      /* v192.11: a worker's view opened by Management is said as that, never as the worker signing in. */
      ...signins.rows.map((r) => (r.view_by_name
        ? { kind: 'view-opened', at: iso(r.at), personId: r.person_id, byName: r.view_by_name as string }
        : { kind: 'signed-in', at: iso(r.at), personId: r.person_id })),
      ...refused.rows.map((r) => ({ kind: 'refused', at: iso(r.at), personId: r.person_id }))
    ].sort((a, b) => String(b.at).localeCompare(String(a.at)))
  });
});
