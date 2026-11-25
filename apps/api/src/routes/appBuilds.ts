import express, { Router } from 'express';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { pool } from '../db/pool.js';
import { requireAuth } from '../auth/middleware.js';

/* ── The Android app for staff (V10.1 A1) ───────────────────────────
   The owner, 23 November 2026: "APK file, our own key". The build on
   GitHub signs the app with Puriflow's key and sends it here (the upload
   token, APP_UPLOAD_TOKEN, held by both); a signed-in person sees the
   newest version on Install the app and gets a download link that works
   for ten minutes — opened by the phone's browser, which saves the file
   (inside the app, Android opens it in the browser too). Nothing here is
   secret: the app is a shell around the live site. The last three kept. */
export const appBuildsRouter = Router();

const KEEP = 3;
const LINK_MS = 10 * 60_000;
const token = () => (process.env.APP_UPLOAD_TOKEN ?? '').trim();
const digest = (s: string) => createHash('sha256').update(s).digest();
const sign = (s: string) => createHmac('sha256', digest(`app-download:${token()}`)).update(s).digest('base64url');

/** The build sends the signed app: the raw file, its version in the headers. */
appBuildsRouter.post('/android', express.raw({ type: () => true, limit: '80mb' }), async (req, res) => {
  const t = token();
  const given = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!t) return res.status(503).json({ error: 'Uploads are not set up on this server (APP_UPLOAD_TOKEN).' });
  if (!given || !timingSafeEqual(digest(given), digest(t))) return res.status(401).json({ error: 'Not the build.' });
  const code = Number(req.headers['x-version-code']);
  const name = String(req.headers['x-version-name'] ?? '').trim();
  const apk = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (!Number.isInteger(code) || code < 1 || !/^[\w.-]{1,32}$/.test(name)) return res.status(400).json({ error: 'Expected X-Version-Code (a whole number) and X-Version-Name.' });
  /* An APK is a zip: "PK\x03\x04" first. */
  if (apk.length < 1024 || apk.readUInt32LE(0) !== 0x04034b50) return res.status(400).json({ error: 'That is not an Android app (APK).' });
  const sha256 = createHash('sha256').update(apk).digest('hex');
  await pool.query(
    `insert into app_builds (platform, version_code, version_name, sha256, size_bytes, apk) values ('android', $1, $2, $3, $4, $5)
     on conflict (platform, version_code) do update set version_name = excluded.version_name, sha256 = excluded.sha256, size_bytes = excluded.size_bytes,
       apk = excluded.apk, uploaded_at = now()`, [code, name, sha256, apk.length, apk]);
  await pool.query(
    `delete from app_builds where platform = 'android' and id not in (select id from app_builds where platform = 'android' order by version_code desc limit $1)`, [KEEP]);
  held = null;
  reading = null;
  uploads += 1;
  res.status(201).json({ versionCode: code, versionName: name, sha256, size: apk.length });
});

async function latest() {
  const { rows: [b] } = await pool.query<{ id: string; version_code: number; version_name: string; sha256: string; size_bytes: number; uploaded_at: Date }>(
    `select id::text as id, version_code, version_name, sha256, size_bytes, uploaded_at from app_builds where platform = 'android' order by version_code desc limit 1`);
  return b ?? null;
}

/** The newest version, for Install the app (anyone signed in). */
appBuildsRouter.get('/android/latest', requireAuth, async (_req, res) => {
  const b = await latest();
  if (!b) return res.status(404).json({ error: 'No Android app yet.', code: 'none' });
  res.json({ versionCode: b.version_code, versionName: b.version_name, size: b.size_bytes, sha256: b.sha256, uploadedAt: b.uploaded_at });
});

/** A link to the newest version, good for ten minutes (the browser opens it without the app's sign-in). */
appBuildsRouter.post('/android/link', requireAuth, async (_req, res) => {
  const b = await latest();
  if (!b || !token()) return res.status(404).json({ error: 'No Android app yet.', code: 'none' });
  const e = Date.now() + LINK_MS;
  res.json({ path: `/app-builds/android/download?b=${encodeURIComponent(b.id)}&e=${e}&s=${sign(`${b.id}.${e}`)}`, versionName: b.version_name, expiresAt: new Date(e).toISOString() });
});

/* Stage C (M3): the newest file is read from the database once and kept in memory (one copy, about the size of the
   app), so twenty phones downloading at once do not each load it; an older one asked for is read and not kept. */
let held: { id: string; version_name: string; apk: Buffer } | null = null;
let reading: Promise<{ id: string; version_name: string; apk: Buffer } | null> | null = null;
/* Round 2 (LOW 3): each upload counts one; a read begun before an upload is not kept (the same version sent again keeps
   its row, so the id alone cannot tell the old file from the new). */
let uploads = 0;
async function fileOf(id: string) {
  if (held?.id === id) return held;
  const newest = (await latest())?.id;
  if (id === newest && reading) return reading;
  const at = uploads;
  const load = pool.query<{ id: string; version_name: string; apk: Buffer }>(`select id::text as id, version_name, apk from app_builds where id = $1`, [id])
    .then(({ rows: [f] }) => f ?? null);
  if (id !== newest) return load;
  reading = load.then((f) => { if (at === uploads) held = f; return f; }).finally(() => { reading = null; });
  return reading;
}

appBuildsRouter.get('/android/download', async (req, res) => {
  const b = String(req.query.b ?? ''), e = Number(req.query.e), s = String(req.query.s ?? '');
  const good = !!token() && /^[0-9a-f-]{36}$/.test(b) && Number.isFinite(e) && e > Date.now() && e <= Date.now() + LINK_MS
    && s.length === 43 && timingSafeEqual(Buffer.from(s), Buffer.from(sign(`${b}.${e}`)));
  if (!good) return res.status(403).type('text/plain').send('This download link has run out. Open Install the app and tap Download again.');
  const f = await fileOf(b);
  if (!f) return res.status(404).type('text/plain').send('That version has been replaced. Open Install the app and tap Download again.');
  res.set({
    'Content-Type': 'application/vnd.android.package-archive',
    'Content-Disposition': `attachment; filename="puriflow-logistics-${f.version_name}.apk"`,
    'Content-Length': String(f.apk.length),
    'Cache-Control': 'no-store'
  });
  res.end(f.apk);
});
