import crypto from 'node:crypto';
import { pool } from '../db/pool.js';
import { reportError } from './errorReport.js';

/* ── What the office is told, besides completed jobs ─────────────────
   A password reset in Settings → Passwords is reported to the office's
   Notifications (Logins & passwords), so the owner sees every reset in
   one place whichever app it was made in.

   Written to ops_events first and sent after, on the same signed channel
   as a completed job. An office server that is restarting at that moment
   still hears of it: the sweep sends whatever is waiting, for two weeks.
   The office's side keeps the event's id, so a repeat is harmless. */

const DAY_MS = 24 * 60 * 60_000;

/** Where events go: OPS_EVENTS_URL, or beside the fulfilment callback
 *  (…/integrations/driver/fulfilment → …/integrations/driver/event). */
export function opsEventsUrl(): string | null {
  const explicit = process.env.OPS_EVENTS_URL?.trim();
  if (explicit) return explicit;
  const fulfilment = process.env.OPS_FULFILLMENT_WEBHOOK_URL?.trim();
  if (!fulfilment) return null;
  try {
    return new URL('event', fulfilment).toString();
  } catch {
    return null;
  }
}

export interface PasswordResetEvent {
  kind: 'password-reset';
  loginCode: string;
  name: string;
  role: string;
  by: string;
  at: string;
}
export interface VanCountLine { container: string; water: string; full: number; empty?: number }
/** What the driver loaded (full bottles leave the store) or brought back (full and empty return to it). */
export interface VanCountEvent {
  kind: 'van-load' | 'van-return';
  branch: string;
  driver: string;
  at: string;
  lines: VanCountLine[];
}
/** The driver's day, as the office's Notifications hear it when they go off duty. */
export interface DaySummaryEvent {
  kind: 'day-summary';
  driver: string;
  branch: string | null;
  at: string;
  stops: number;
  bottlesOut: number;
  bottlesBack: number;
  cash: number;
  card: number;
  notes?: string;
}
/** The driver could not deliver an order (v96): the office sets a new date. */
export interface NotDeliveredEvent {
  kind: 'not-delivered';
  externalReference: string;
  reference: string;
  reason: string;
  label: string;
  note: string | null;
  driver: string;
  at: string;
  /** How many times this order has now come back undelivered. */
  attempt: number;
}
/** A login added, renamed, or switched off or on in Settings → Team logins (v99). */
export interface LoginChangeEvent {
  kind: 'login-change';
  /** 'device-released' (25 October): the phone holding a driver's or technician's login let go in Team logins. */
  /** 'view-opened' (Ops v192.11): Management opened the worker's view from an office device, read-only. */
  /** V91-DEV1: 'device-waiting' (a new device asks), 'device-approved', 'device-removed' (Management in Team logins). */
  action: 'created' | 'renamed' | 'switched-off' | 'switched-on' | 'erased' | 'owner-marked' | 'device-released' | 'view-opened'
    | 'device-waiting' | 'device-approved' | 'device-removed';
  /** v140: with 'erased', this app's id for the login (the office keeps its chat under it). */
  driverId?: string;
  loginCode: string;
  previousLoginCode?: string | null;
  name: string;
  previousName?: string | null;
  role: string;
  by: string;
  at: string;
}
/** v105: the driver at the gate asks the office to phone the customer (drivers never carry the number). */
export interface CallCustomerEvent {
  kind: 'call-customer';
  externalReference: string;
  reference: string;
  driver: string;
  at: string;
  note?: string | null;
}
/** v105: a technician's job card before it is signed, so the office sees how far it has got. */
export interface JobProgressEvent {
  kind: 'job-progress';
  externalReference: string;
  reference: string;
  jobCardNo: string | null;
  technician: string;
  stage: 'checked-in' | 'saved' | 'checked-out';
  at: string;
  checkInAt: string | null;
  checkOutAt: string | null;
  partsDone?: number;
  partsTotal?: number;
}
/** v132: a second driver signed for an order another driver had already completed. Not counted; kept for the office. */
export interface SecondCompletionEvent {
  kind: 'second-completion';
  externalReference: string;
  reference: string;
  driver: string;
  handledBy: string;
  handledAt: string;
  delivered: number;
  collected: number;
  at: string;
}
/** v136, without the password since v161: a login chose, kept or reset its password — told to the owner in Puriflow Ops. */
export interface PasswordKeptEvent {
  kind: 'password-kept';
  loginCode: string;
  name: string;
  role: string;
  how: 'given' | 'reset' | 'chosen' | 'kept' | 'reset by email';
  /** Ops v192.11: an issued password ('given', 'reset'), sealed for the owner's password manager (services/vault.ts). */
  sealed?: string;
  at: string;
}
/** v219.8 (P1-8): a driver's or technician's ask for extra time, for Management to answer in the office. */
export interface ExtraTimeEvent {
  kind: 'extra-time';
  requestId: string;
  name: string;
  role: string;
  branch: string | null;
  loginCode: string | null;
  minutes: number;
  reason: string;
  at: string;
}
/** G1 (the owner's quality reset, 16 November; PF-2611-00155): work a phone could not send yet, kept on it for the person
 *  who did it while someone else is signed in there. It is sent only when that person signs in on the phone again. */
export type KeptStep = 'checked-in' | 'saved' | 'checked-out' | 'completed' | 'delivered' | 'not-delivered';
export interface KeptOnPhoneEvent {
  kind: 'kept-on-phone';
  externalReference: string;
  reference: string;
  what: 'job-card' | 'delivery';
  keptFor: string;
  signedInAs: string;
  steps: KeptStep[];
  queuedAt: string | null;
  at: string;
}
export type OpsEvent = PasswordResetEvent | VanCountEvent | DaySummaryEvent | NotDeliveredEvent | LoginChangeEvent | CallCustomerEvent | JobProgressEvent
  | SecondCompletionEvent | PasswordKeptEvent | ExtraTimeEvent | KeptOnPhoneEvent;

/** Kept, then sent. Never throws into the caller: the reset has happened either way. */
export async function reportToOps(event: OpsEvent): Promise<string | null> {
  try {
    const { rows } = await pool.query<{ id: string }>(
      'insert into ops_events (kind, payload) values ($1, $2) returning id',
      [event.kind, JSON.stringify(event)]
    );
    void deliver(rows[0].id).catch((err) => console.error('[ops-events] send failed', err));
    return rows[0].id;
  } catch (err) {
    console.error('[ops-events] could not record', err);
    return null;
  }
}

async function deliver(id: string): Promise<boolean> {
  const url = opsEventsUrl();
  const secret = process.env.OPS_CALLBACK_SIGNING_SECRET;
  if (!url || !secret) return false;
  const { rows } = await pool.query<{ payload: OpsEvent; delivered_at: Date | null }>(
    'select payload, delivered_at from ops_events where id = $1',
    [id]
  );
  if (!rows[0] || rows[0].delivered_at) return true;
  const body = JSON.stringify({ id, ...rows[0].payload });
  const timestamp = String(Date.now());
  const signature = crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  let error: string | null = null;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Puriflow-Timestamp': timestamp, 'X-Puriflow-Signature': `sha256=${signature}` },
      body,
      signal: controller.signal
    });
    clearTimeout(timeout);
    if (res.ok) {
      await pool.query('update ops_events set delivered_at = now(), attempts = attempts + 1, last_error = null where id = $1', [id]);
      return true;
    }
    error = `office answered ${res.status}`;
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
  }
  await pool.query('update ops_events set attempts = attempts + 1, last_error = $2 where id = $1', [id, error]);
  return false;
}

/**
 * "Test the link", from the management login: one signed ping to the
 * office, answered in words. Nothing is recorded. The office on Render's
 * free plan sleeps when idle and takes up to a minute to wake, so this
 * waits that long and says so.
 */
export async function pingOffice(): Promise<{ configured: boolean; host: string | null; ok: boolean; status: number; ms: number; verdict: string; message: string }> {
  const url = opsEventsUrl();
  const secret = process.env.OPS_CALLBACK_SIGNING_SECRET;
  const host = (() => { try { return url ? new URL(url).host : null; } catch { return url; } })();
  if (!url || !secret) {
    return { configured: false, host, ok: false, status: 0, ms: 0, verdict: 'not-configured',
      message: !url ? 'OPS_FULFILLMENT_WEBHOOK_URL is not set on this server (Render → the Logistics API service → Environment).'
        : 'OPS_CALLBACK_SIGNING_SECRET is not set on this server.' };
  }
  const body = JSON.stringify({ id: crypto.randomUUID(), kind: 'ping', at: new Date().toISOString() });
  const timestamp = String(Date.now());
  const signature = crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  const started = Date.now();
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 55_000);
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Puriflow-Timestamp': timestamp, 'X-Puriflow-Signature': `sha256=${signature}` },
      body,
      signal: controller.signal
    });
    clearTimeout(timeout);
    const ms = Date.now() - started;
    if (res.ok) {
      return { configured: true, host, ok: true, status: res.status, ms, verdict: 'ok',
        message: `Reached the office at ${host} in ${(ms / 1000).toFixed(1)} s and the signature was accepted.`
          + (ms > 8_000 ? ' It was slow to answer: on Render\'s free plan it sleeps when idle and has now woken.' : '') };
    }
    if (res.status === 401) {
      return { configured: true, host, ok: false, status: 401, ms, verdict: 'signature',
        message: `The office at ${host} answered 401: it does not accept this server's signature. OPS_CALLBACK_SIGNING_SECRET must be exactly the same value on both services in Render.` };
    }
    if (res.status === 404 || res.status === 405) {
      return { configured: true, host, ok: false, status: res.status, ms, verdict: 'wrong-address',
        message: `${host} answered ${res.status}. OPS_FULFILLMENT_WEBHOOK_URL must be the office app's address followed by /integrations/driver/fulfilment, and the office must be running the latest code.` };
    }
    return { configured: true, host, ok: false, status: res.status, ms, verdict: 'error', message: `The office at ${host} answered ${res.status}.` };
  } catch (err) {
    const ms = Date.now() - started;
    return { configured: true, host, ok: false, status: 0, ms, verdict: 'unreachable',
      message: `No answer from ${host} within ${(ms / 1000).toFixed(0)} s (${err instanceof Error ? err.message : String(err)}). Check OPS_FULFILLMENT_WEBHOOK_URL, and that the office service is up in Render.` };
  }
}

let sweeping = false;
/** Everything still waiting, from the last two weeks. Called by the callback sweep. */
export async function sweepOpsEvents(limit = 50): Promise<{ tried: number; delivered: number }> {
  if (sweeping || !opsEventsUrl()) return { tried: 0, delivered: 0 };
  sweeping = true;
  let tried = 0;
  let delivered = 0;
  try {
    const { rows } = await pool.query<{ id: string }>(
      `select id from ops_events where delivered_at is null and created_at > now() - ($1 || ' milliseconds')::interval
        order by created_at limit $2`,
      [String(14 * DAY_MS), limit]
    );
    for (const r of rows) {
      tried++;
      if (await deliver(r.id)) delivered++;
    }
    if (tried) console.log(`[ops-events] sweep: ${delivered} of ${tried} waiting event(s) now with the office`);
  } catch (err) {
    console.error('[ops-events] sweep failed', err);
    /* Ops v104: the office not hearing of finished work is worth an alert. */
    void reportError(err, { where: 'ops-events sweep' });
  } finally {
    sweeping = false;
  }
  return { tried, delivered };
}
