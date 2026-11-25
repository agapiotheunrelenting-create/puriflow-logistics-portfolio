import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { requireAuth, requireRole } from '../auth/middleware.js';
import { UNDERTAKING, signerNameProblem, undertakingText } from '../services/undertaking.js';

/**
 * v136 — the confidentiality undertaking (services/undertaking.ts says what it is).
 *
 *   GET  /undertaking              the words to sign, and whether this login has signed this version
 *   POST /undertaking              signed: the version, the full name, the signature, agreed
 *   GET  /undertaking/signed       management: who signed which version and when, and who has not yet
 *   GET  /undertaking/signed/:id   management: one, as it was signed
 */
export const undertakingRouter = Router();
undertakingRouter.use(requireAuth);

export async function undertakingNeeded(driverId: string): Promise<string | null> {
  const { rows } = await pool.query('select 1 from undertakings where driver_id = $1 and version = $2', [driverId, UNDERTAKING.version]);
  return rows.length ? null : UNDERTAKING.version;
}

undertakingRouter.get('/', async (req, res) => {
  const { rows: [mine] } = await pool.query<{ signed_at: Date }>(
    'select signed_at from undertakings where driver_id = $1 and version = $2', [req.auth!.driverId, UNDERTAKING.version]);
  res.json({ ...UNDERTAKING, signedAt: mine?.signed_at ?? null, needed: !mine });
});

const PNG = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;
undertakingRouter.post('/', async (req, res) => {
  const parsed = z.object({
    version: z.string().max(20),
    fullName: z.string().max(140),
    signature: z.string().max(900_000).regex(PNG, 'Sign in the box.'),
    agreed: z.literal(true, { errorMap: () => ({ message: 'Tick the box to agree.' }) })
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid request.' });
  const b = parsed.data;
  if (b.version !== UNDERTAKING.version) return res.status(409).json({ error: 'The undertaking has changed since this page opened. Open it again and read it.' });
  const problem = signerNameProblem(b.fullName);
  if (problem) return res.status(400).json({ error: problem });
  const name = b.fullName.trim().replace(/\s+/g, ' ');
  const { rows: [row] } = await pool.query<{ signed_at: Date }>(
    `insert into undertakings (driver_id, version, full_name, signature, words) values ($1, $2, $3, $4, $5)
     on conflict (driver_id, version) do nothing returning signed_at`,
    [req.auth!.driverId, UNDERTAKING.version, name, b.signature, undertakingText()]);
  if (row) console.log(`[undertaking] ${req.auth!.name} signed ${UNDERTAKING.version}`);
  res.status(row ? 201 : 200).json({ signedAt: row?.signed_at ?? null, version: UNDERTAKING.version });
});

undertakingRouter.get('/signed', requireRole('management'), async (_req, res) => {
  const { rows: signed } = await pool.query(
    `select t.id, t.version, t.full_name as "fullName", t.signed_at as "signedAt", d.id as "driverId", d.name, d.login_code as "loginCode", d.role
       from undertakings t join drivers d on d.id = t.driver_id order by t.signed_at desc`);
  const { rows: waiting } = await pool.query(
    `select d.id, d.name, d.login_code as "loginCode", d.role from drivers d
      where d.active and not exists (select 1 from undertakings t where t.driver_id = d.id and t.version = $1) order by d.name`, [UNDERTAKING.version]);
  res.json({ version: UNDERTAKING.version, signed, waiting });
});

undertakingRouter.get('/signed/:id', requireRole('management'), async (req, res) => {
  if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) return res.status(404).json({ error: 'No such undertaking.' });
  const { rows: [r] } = await pool.query(
    `select t.id, t.version, t.full_name as "fullName", t.signature, t.words, t.signed_at as "signedAt", d.name, d.login_code as "loginCode", d.role
       from undertakings t join drivers d on d.id = t.driver_id where t.id = $1`, [req.params.id]);
  if (!r) return res.status(404).json({ error: 'No such undertaking.' });
  res.setHeader('Cache-Control', 'no-store');
  res.json({ undertaking: r });
});
