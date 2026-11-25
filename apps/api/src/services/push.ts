import webpush, { type PushSubscription } from 'web-push';
import { pool } from '../db/pool.js';

/* ── Push notifications ──────────────────────────────────────────────
   The app is opened from a link, not installed from a store, so the
   phone's own notifications come through the browser's push service:
   a "web push" subscription that the driver turns on once, on their
   device, from the Dashboard. On Android it works from the browser or
   the Home Screen icon; on an iPhone it works once the app is added to
   the Home Screen (iOS 16.4 and later), and the Dashboard says so.

   The server signs every push with a key pair of its own (VAPID). The
   pair is made here on the first start and kept in the database — it
   is never typed into Render, never sent through chat, never in the
   code. A second instance starting at the same moment finds the row
   the first one wrote and uses that. */

let details: { publicKey: string; privateKey: string } | null = null;
let starting: Promise<{ publicKey: string; privateKey: string } | null> | null = null;

function contact(): string {
  const explicit = process.env.PUSH_CONTACT?.trim();
  if (explicit && /^(mailto:|https:\/\/)/.test(explicit)) return explicit;
  const origin = (process.env.CORS_ORIGIN ?? '').trim();
  if (/^https:\/\/[\w.:-]+\/?$/.test(origin)) return origin.replace(/\/$/, '');
  return 'mailto:hello@example.com';
}

export async function ensurePushKeys(): Promise<{ publicKey: string; privateKey: string } | null> {
  if (details) return details;
  if (!starting) {
    starting = (async () => {
      try {
        const { rows } = await pool.query<{ public_key: string; private_key: string }>('select public_key, private_key from push_keys where id = 1');
        let pair = rows[0] ? { publicKey: rows[0].public_key, privateKey: rows[0].private_key } : null;
        if (!pair) {
          const made = webpush.generateVAPIDKeys();
          await pool.query('insert into push_keys (id, public_key, private_key) values (1, $1, $2) on conflict (id) do nothing', [made.publicKey, made.privateKey]);
          const { rows: again } = await pool.query<{ public_key: string; private_key: string }>('select public_key, private_key from push_keys where id = 1');
          pair = again[0] ? { publicKey: again[0].public_key, privateKey: again[0].private_key } : made;
        }
        webpush.setVapidDetails(contact(), pair.publicKey, pair.privateKey);
        details = pair;
        return pair;
      } catch (err) {
        console.error('[push] keys unavailable', err);
        starting = null;
        return null;
      }
    })();
  }
  return starting;
}

export async function publicKey(): Promise<string | null> {
  return (await ensurePushKeys())?.publicKey ?? null;
}

export interface Subscription { endpoint: string; keys: { p256dh: string; auth: string } }

export async function saveSubscription(driverId: string, sub: Subscription, userAgent: string | null): Promise<void> {
  await pool.query(
    `insert into push_subscriptions (driver_id, endpoint, p256dh, auth, user_agent)
     values ($1, $2, $3, $4, $5)
     on conflict (endpoint) do update set driver_id = excluded.driver_id, p256dh = excluded.p256dh, auth = excluded.auth,
       user_agent = excluded.user_agent, last_error = null`,
    [driverId, sub.endpoint, sub.keys.p256dh, sub.keys.auth, userAgent]
  );
}

export async function removeSubscription(driverId: string, endpoint: string): Promise<void> {
  await pool.query('delete from push_subscriptions where driver_id = $1 and endpoint = $2', [driverId, endpoint]);
}

export interface PushNote {
  title: string;
  body: string;
  /** Where a tap opens the app, within it: "/run-sheet". */
  url?: string;
  /** Two notes with one tag replace each other rather than stack. */
  tag?: string;
}

interface SubRow { id: string; endpoint: string; p256dh: string; auth: string }

async function sendTo(rows: SubRow[], note: PushNote): Promise<{ sent: number; failed: number }> {
  if (!rows.length) return { sent: 0, failed: 0 };
  const keys = await ensurePushKeys();
  if (!keys) return { sent: 0, failed: rows.length };
  const body = JSON.stringify(note);
  let sent = 0;
  let failed = 0;
  for (const r of rows) {
    const sub: PushSubscription = { endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } };
    try {
      /* v113 (DRV-04): a push service's passing failure (a 5xx, a dropped
         connection, a 429) is tried once more after a second; a subscription
         that is gone (404/410) is not. */
      try {
        await webpush.sendNotification(sub, body, { TTL: 6 * 3600, urgency: 'high' });
      } catch (first) {
        const st = (first as { statusCode?: number }).statusCode;
        if (st === 404 || st === 410 || (st && st < 500 && st !== 429)) throw first;
        await new Promise((r) => setTimeout(r, 1000));
        await webpush.sendNotification(sub, body, { TTL: 6 * 3600, urgency: 'high' });
      }
      sent++;
      await pool.query('update push_subscriptions set last_used_at = now(), last_error = null where id = $1', [r.id]);
    } catch (err) {
      failed++;
      const status = (err as { statusCode?: number }).statusCode;
      /* The browser has dropped the subscription (the driver turned it
         off, cleared the site, or changed phones): nothing to send to. */
      if (status === 404 || status === 410) {
        await pool.query('delete from push_subscriptions where id = $1', [r.id]);
      } else {
        await pool.query('update push_subscriptions set last_error = $2 where id = $1', [r.id, `${status ?? ''} ${(err as Error).message ?? ''}`.trim().slice(0, 300)]);
      }
    }
  }
  return { sent, failed };
}

/** Every phone this person turned notifications on with. Never throws. */
export async function pushToDriver(driverId: string, note: PushNote): Promise<{ sent: number; failed: number }> {
  try {
    const { rows } = await pool.query<SubRow>('select id, endpoint, p256dh, auth from push_subscriptions where driver_id = $1', [driverId]);
    return await sendTo(rows, note);
  } catch (err) {
    console.error('[push] send failed', err);
    return { sent: 0, failed: 0 };
  }
}

/** Everyone active in a role: a job for nobody in particular is for all of them. */
export async function pushToRole(role: 'driver' | 'technician', note: PushNote): Promise<{ sent: number; failed: number }> {
  try {
    const { rows } = await pool.query<SubRow>(
      `select s.id, s.endpoint, s.p256dh, s.auth from push_subscriptions s
         join drivers d on d.id = s.driver_id where d.active and d.role = $1`,
      [role]
    );
    return await sendTo(rows, note);
  } catch (err) {
    console.error('[push] send failed', err);
    return { sent: 0, failed: 0 };
  }
}

/** How many phones a person has turned notifications on with — for the Dashboard's wording. */
export async function subscriptionCount(driverId: string): Promise<number> {
  const { rows } = await pool.query<{ n: string }>('select count(*)::text as n from push_subscriptions where driver_id = $1', [driverId]);
  return Number(rows[0]?.n ?? 0);
}
