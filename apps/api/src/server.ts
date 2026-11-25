import 'dotenv/config';
// Patches Express to forward a rejected promise from an async route handler to the error
// middleware below. Without this, Express 4 silently drops it as an unhandled rejection —
// which, depending on Node's config, can crash the entire process on a single bad request
// (confirmed the hard way: a vehicle FK violation on one technician's completion took down
// every driver's session too). Must be imported before any router that defines async routes.
import 'express-async-errors';
import express from 'express';
import cors from 'cors';
import { authRouter } from './routes/auth.js';
import { driverRouter } from './routes/driver.js';
import { appBuildsRouter } from './routes/appBuilds.js';
import { managementRouter } from './routes/management.js';
import { integrationsRouter } from './routes/integrations.js';
import { trainingRouter } from './routes/training.js';
import { teamChatRouter } from './routes/teamChat.js';
import { warehouseRouter } from './routes/warehouse.js';
import { collectionsRouter } from './routes/collections.js';
import { surveysRouter } from './routes/surveys.js';
import { sopsRouter } from './routes/sops.js';
import { workshopRouter } from './routes/workshop.js';
import { fuelRouter } from './routes/fuel.js';
import { passkeysRouter } from './routes/passkeys.js';
import { undertakingRouter } from './routes/undertaking.js';
import { claraVoiceRouter } from './routes/claraVoice.js';
import { announceAccessWindow } from './auth/accessWindow.js';
import { rateLimit, byDriverOrIp } from './middleware/rateLimit.js';
import { translateDbError } from './middleware/dbErrors.js';
import { startOpsCallbackSweep } from './services/opsCallback.js';
import { startPositionsPrune } from './services/positionsPrune.js';
import { startDailyKm } from './services/dailyKm.js';
import { ensurePushKeys } from './services/push.js';
import { checkEmailOnStart, emailStatusLine } from './services/email.js';
import { clientErrorsRouter } from './routes/clientErrors.js';
import { errorAlertsOn, reportError } from './services/errorReport.js';
import { checkFiles, securityHeaders } from './middleware/fileCheck.js';
import { signingSecretsLine } from './auth/jwt.js';
import { deviceGate, lockForcedOff, lockOn, pruneDevices, rescueSet } from './auth/deviceLock.js';
import { deviceAccessRouter, devicesRouter } from './routes/devices.js';

const app = express();

/* Render terminates TLS at its edge, so without this every request
   looks like it came from 10.x and the rate limiter would put every
   driver in the country into one bucket. */
app.set('trust proxy', 1);
app.disable('x-powered-by');
/* v161: the security headers on every answer (middleware/fileCheck.ts). */
app.use(securityHeaders);

/* Only registered devices: the app sends its device's key (X-Device-Key) and reads a new one the server hands it. */
app.use(cors({ origin: process.env.CORS_ORIGIN || 'http://localhost:5173', credentials: true, exposedHeaders: ['X-Device-Key-Issued'] }));
app.use(
  express.json({
    limit: '5mb', // signatures + an optional proof-of-delivery photo travel as base64 in the completion payload
    verify: (req, _res, buf) => {
      (req as unknown as { rawBody: Buffer }).rawBody = Buffer.from(buf);
    }
  })
);

/* v161: every photo, signature or PDF in a request is checked by its bytes, not only its label. */
app.use(checkFiles);

app.get('/health', (_req, res) => res.json({ ok: true }));

/* ── Rate limits ─────────────────────────────────────────────────────
   There were none. A phone with a stuck retry loop in a dead spot —
   the likeliest thing to happen to this app — could hammer the API
   until it fell over for every driver on shift, and nothing stood
   between the sign-in screen and a dictionary.

   Two ceilings. The sign-in one is tight because a driver types a code
   once or twice a day; the general one is generous enough that a run
   sheet, a completion with photos and a position ping never meet it. */
app.use(
  '/auth',
  rateLimit({
    windowMs: 15 * 60_000,
    max: Number(process.env.AUTH_RATE_LIMIT ?? 30),
    message: 'Too many sign-in attempts from this connection. Wait a few minutes.'
  })
);
app.use(
  rateLimit({
    windowMs: 60_000,
    max: Number(process.env.RATE_LIMIT_PER_MINUTE ?? 240),
    key: byDriverOrIp
  })
);

/* ── The front door ──────────────────────────────────────────────────
   This address is the server the app talks to, not a page for people.
   Opened in a browser it answered {"error":"Missing bearer token."} —
   true (every route here wants a signed-in app), but it read as a fault.
   It now says what it is and where the app is, and a browser's own
   requests for an icon or robots.txt no longer count as failed sign-ins
   in the logs. Every other address still needs a signed-in app. */
const appAddress = (process.env.CORS_ORIGIN ?? '').trim();
const appLink = /^https?:\/\/[\w.:-]+\/?$/.test(appAddress) ? appAddress : '';
app.get('/', (req, res) => {
  if (req.accepts(['json', 'html']) === 'html') {
    res.type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>Puriflow Logistics — server</title>
<style>body{margin:0;font:16px/1.5 system-ui,sans-serif;background:#f4f7fa;color:#0e2233;display:grid;place-items:center;min-height:100vh}
main{max-width:34rem;padding:24px}h1{font-size:20px;margin:0 0 8px}p{margin:0 0 10px;color:#41576b}a{color:#0e7a67;font-weight:600}
@media (prefers-color-scheme:dark){body{background:#0e1620;color:#e6eef4}p{color:#a9bccb}a{color:#4fc3a8}}</style></head>
<body><main><h1>Puriflow Logistics server — running</h1>
<p>This is the server the Driver App talks to. There is nothing to use here directly.</p>
${appLink ? `<p>Drivers, technicians and the office open the app at <a href="${appLink}">${appLink.replace(/^https?:\/\//, '').replace(/\/$/, '')}</a>.</p>` : ''}
</main></body></html>`);
    return;
  }
  res.json({ service: 'Puriflow Logistics API', ok: true, ...(appLink ? { app: appLink } : {}) });
});
app.get('/favicon.ico', (_req, res) => res.status(204).end());
/* Only registered devices (the owner, 14 November 2026; auth/deviceLock.ts): sign-in and sessions only from a device
   the app has registered, while the lock is on; the code box and the app's question "am I registered?" just after. */
/* V10.1 A1: the Android app for staff — sent by the build on GitHub (its own token), downloaded by a link that works for
   ten minutes: before the device gate (neither is a phone's session). */
app.use('/app-builds', appBuildsRouter);
app.use(deviceGate);
app.use('/device', deviceAccessRouter);
app.get('/robots.txt', (_req, res) => res.type('text/plain').send('User-agent: *\nDisallow: /\n'));

app.use('/auth', authRouter);
/* Settings → Devices (Management). */
app.use('/devices', devicesRouter);
/* v136: a manager's passkeys, and the confidentiality undertaking — before driverRouter, whose requireAuth covers all. */
app.use('/passkeys', passkeysRouter);
app.use('/undertaking', undertakingRouter);
// integrationsRouter first: driverRouter below applies requireAuth to its whole router with
// `.use(requireAuth)`, which — since it's mounted at '/' — would otherwise intercept every
// request (including the HMAC-authenticated ops webhook) before Express even checks whether
// driverRouter has a matching route for it.
app.use('/', integrationsRouter);
// v97: before driverRouter, whose requireAuth covers everything it is handed.
app.use('/training', trainingRouter);
// Ops v99 (§17): the office-and-field team chat.
app.use('/team-chat', teamChatRouter);
// Ops v104: a phone's crash, passed on to Sentry — before driverRouter, as it needs no sign-in.
app.use('/client-errors', clientErrorsRouter);
// v105: the Warehouse Coordinator's count, to Puriflow Inventory.
app.use('/warehouse', warehouseRouter);
/* Ops v195: Supply Collections — a purchase order fetched from the supplier, answered to Puriflow Inventory. */
app.use('/collections', collectionsRouter);
/* Ops release 12 (v216.8): site evaluations, the technician's notebook on site (relayed to Ops; nothing kept here). */
app.use('/surveys', surveysRouter);
/* Ops v192.12: the SOPs for this login's role, read from the office. */
app.use('/sops', sopsRouter);
/* Ops v148: the Workshop's repairs, kept in Puriflow Ops. */
app.use('/workshop', workshopRouter);
/* v114: fuel consumption — each fill-up, into Ops' Expenses. */
app.use('/fuel', fuelRouter);
/* v114: Clara's new lines, in her voice (made by Puriflow Ops). */
app.use('/clara-voice', claraVoiceRouter);
app.use('/', driverRouter);
app.use('/', managementRouter);

app.use((err: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  /* Things the body parser throws before any route is reached.
     Express raises a SyntaxError for malformed JSON and an
     entity.too.large for an oversized one — a driver's phone sending
     a photo bigger than the 5mb limit is the realistic case. Both were
     coming back as 500, which is wrong twice over: it tells the caller
     the server broke when the REQUEST was at fault, and it buries the
     fact in the same log line as a genuine fault, so the one place you
     look for real trouble fills with other people's typos. */
  const e = err as { type?: string };
  if (e?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'That request body is not valid JSON.' });
  }
  if (e?.type === 'entity.too.large') {
    return res.status(413).json({
      error: 'That is larger than the app accepts. Try the photo again at a smaller size.'
    });
  }
  if (e?.type === 'encoding.unsupported' || e?.type === 'charset.unsupported') {
    return res.status(400).json({ error: 'That request used an encoding this system does not read.' });
  }

  /* A constraint violation is the CALLER's mistake, not a fault here.
     Reporting it as 500 told the office the server was broken when
     they had simply typed an area that is not a route. */
  const fromDb = translateDbError(err);
  if (fromDb) return res.status(fromDb.status).json({ error: fromDb.error });

  console.error(err);
  /* Ops v104: a fault nobody expected goes to Sentry when SENTRY_DSN is set
     (services/errorReport.ts) — the route's pattern, never its ids or body. */
  void reportError(err, { where: 'server', tags: { route: `${req.method} ${req.baseUrl}${req.route?.path ?? ''}`.slice(0, 120) } });
  return res.status(500).json({ error: 'Internal server error.' });
});

// Defense in depth beyond express-async-errors: anything outside a request's async chain
// (a fire-and-forget call missing its own .catch, a timer callback) still must not take the
// whole server down for every other driver mid-shift.
process.on('unhandledRejection', (reason) => {
  console.error('[unhandled-rejection]', reason);
  void reportError(reason, { where: 'unhandled-rejection' });
});
process.on('uncaughtException', (err) => {
  console.error('[uncaught-exception]', err);
  void reportError(err, { where: 'uncaught-exception' });
});

const port = Number(process.env.PORT) || 4000;
app.listen(port, () => {
  console.log(`Puriflow API listening on :${port}`);
  /* v161: whether the signing secrets come from Render (never their values). */
  console.log(signingSecretsLine());
  announceAccessWindow();
  /* Whether a driver's "Email note to customer" reaches anyone. */
  console.log(emailStatusLine());
  /* Ops v104: whether a fault reaches Sentry (SENTRY_DSN) — said once, never the value. */
  console.log(errorAlertsOn() ? '[errors] Sentry alerts on' : '[errors] Sentry alerts off — set SENTRY_DSN on this service to turn them on');
  void checkEmailOnStart().catch((e) => console.error('[email] start-up check failed', e));
  startOpsCallbackSweep();
  startPositionsPrune();
  /* v136: the kilometres driven on duty, kept as daily totals before the positions go. */
  startDailyKm();
  /* The push key pair: made on the first start, read on every other. */
  void ensurePushKeys().then((k) => console.log(k ? '[push] ready' : '[push] not available'));
  /* Only registered devices: on or off, and whether the emergency code is set (never its value). */
  void lockOn().then((on) => console.log(`[devices] only registered devices: ${lockForcedOff() ? 'off in Render (DEVICE_GATE=off)' : on ? 'on' : 'off'}; emergency code ${rescueSet() ? 'set' : 'not set'}`))
    .catch(() => console.log('[devices] the lock could not be read at start-up'));
  /* A device unused for six months comes off the list (twice a day). */
  const prune = () => void pruneDevices().then((n) => n && console.log(`[devices] ${n} unused device(s) taken off the list`)).catch(() => undefined);
  prune();
  setInterval(prune, 12 * 60 * 60_000).unref();
});
