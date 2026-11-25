import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
  type AuthenticationResponseJSON, type AuthenticatorTransportFuture, type RegistrationResponseJSON
} from '@simplewebauthn/server';
import { pool } from '../db/pool.js';

/**
 * v136 — PASSKEYS FOR A MANAGER'S TEAM LOGINS (the owner, 18 October: "Driver App: the same passkey option for Team
 * logins"), as Puriflow Ops has had since v135. The authorisation code was typed for every reset, every login added
 * and every rename; a passkey replaces the typing: the manager confirms with what unlocks their phone or laptop —
 * fingerprint, face or PIN — and the browser hands the app a signature made by a key that never leaves the device.
 * Only the public half is kept here; no fingerprint or face ever reaches the app. The code stays as the fallback.
 * A passkey is added only with the authorisation code (or another passkey): a phone left signed in must not be
 * able to add a stranger's device.
 */
const RP_NAME = 'Puriflow Driver App';
const CHALLENGE_MS = 5 * 60_000;
const challenges = new Map<string, { challenge: string; until: number; kind: 'register' | 'confirm'; origin: string; rpId: string }>();
const sweep = () => { const now = Date.now(); for (const [k, v] of challenges) if (v.until <= now) challenges.delete(k); };

export class PasskeyError extends Error { constructor(public status: number, message: string) { super(message); } }

/** The site the phone is on, when it is the app's own; its host is the passkey's home. */
export function siteOf(origin: string | undefined): { origin: string; rpId: string } {
  const allowed = [process.env.CORS_ORIGIN || 'http://localhost:5173', process.env.WEBAUTHN_ORIGIN || '']
    .map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean);
  const o = (origin ?? '').trim().replace(/\/+$/, '') || allowed[0] || '';
  if (!o || !allowed.includes(o)) throw new PasskeyError(400, 'Passkeys work in the Driver App itself. Open it at its own address and try again.');
  return { origin: o, rpId: new URL(o).hostname };
}

interface Row { id: string; driver_id: string; public_key: Buffer; counter: string; transports: string[]; name: string; rp_id: string;
  created_at: Date; last_used_at: Date | null }
const transportsOf = (t: string[]) => t as AuthenticatorTransportFuture[];

export async function passkeysOf(driverId: string, rpId?: string) {
  const { rows } = await pool.query<Row>(
    `select * from driver_passkeys where driver_id = $1 ${rpId ? 'and rp_id = $2' : ''} order by created_at`, rpId ? [driverId, rpId] : [driverId]);
  return rows;
}
export const shapePasskey = (r: Row) => ({ id: r.id, name: r.name, site: r.rp_id, addedAt: r.created_at, lastUsedAt: r.last_used_at });

export async function registrationOptions(who: { id: string; loginCode: string; name: string }, sessionKey: string, origin: string | undefined) {
  sweep();
  const site = siteOf(origin);
  const mine = await passkeysOf(who.id, site.rpId);
  const options = await generateRegistrationOptions({
    rpName: RP_NAME, rpID: site.rpId, userName: who.loginCode, userDisplayName: who.name,
    userID: new TextEncoder().encode(who.id), attestationType: 'none',
    authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
    excludeCredentials: mine.map((p) => ({ id: p.id, transports: transportsOf(p.transports) }))
  });
  challenges.set(sessionKey, { challenge: options.challenge, until: Date.now() + CHALLENGE_MS, kind: 'register', ...site });
  return options;
}

export async function register(driverId: string, sessionKey: string, response: RegistrationResponseJSON, name: string) {
  const c = challenges.get(sessionKey);
  challenges.delete(sessionKey);
  if (!c || c.kind !== 'register' || c.until <= Date.now()) throw new PasskeyError(400, 'That took too long. Add the passkey again.');
  let v;
  try {
    v = await verifyRegistrationResponse({ response, expectedChallenge: c.challenge, expectedOrigin: c.origin, expectedRPID: c.rpId, requireUserVerification: true });
  } catch (e) {
    throw new PasskeyError(400, `The device's answer could not be checked (${e instanceof Error ? e.message : 'unknown'}).`);
  }
  if (!v.verified || !v.registrationInfo) throw new PasskeyError(400, 'The device did not confirm it.');
  const cred = v.registrationInfo.credential;
  await pool.query(
    `insert into driver_passkeys (id, driver_id, public_key, counter, transports, name, rp_id, device_type, backed_up)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [cred.id, driverId, Buffer.from(cred.publicKey), cred.counter, cred.transports ?? response.response.transports ?? [], name, c.rpId,
      v.registrationInfo.credentialDeviceType, v.registrationInfo.credentialBackedUp]);
}

export async function confirmOptions(driverId: string, sessionKey: string, origin: string | undefined) {
  sweep();
  const site = siteOf(origin);
  const mine = await passkeysOf(driverId, site.rpId);
  if (!mine.length) throw new PasskeyError(400, 'This login has no passkey on this site yet. Use the authorisation code, then add this device.');
  const options = await generateAuthenticationOptions({
    rpID: site.rpId, userVerification: 'required',
    allowCredentials: mine.map((p) => ({ id: p.id, transports: transportsOf(p.transports) }))
  });
  challenges.set(sessionKey, { challenge: options.challenge, until: Date.now() + CHALLENGE_MS, kind: 'confirm', ...site });
  return options;
}

/** Throws unless one of this manager's passkeys signed this challenge, with their finger, face or PIN. */
export async function confirm(driverId: string, sessionKey: string, response: AuthenticationResponseJSON): Promise<string> {
  const c = challenges.get(sessionKey);
  challenges.delete(sessionKey);
  if (!c || c.kind !== 'confirm' || c.until <= Date.now()) throw new PasskeyError(400, 'That took too long. Confirm again.');
  const { rows: [p] } = await pool.query<Row>(`select * from driver_passkeys where id = $1 and driver_id = $2`, [response.id, driverId]);
  if (!p) throw new PasskeyError(403, 'That passkey is not this login\'s.');
  let v;
  try {
    v = await verifyAuthenticationResponse({ response, expectedChallenge: c.challenge, expectedOrigin: c.origin, expectedRPID: c.rpId,
      requireUserVerification: true,
      credential: { id: p.id, publicKey: new Uint8Array(p.public_key), counter: Number(p.counter), transports: transportsOf(p.transports) } });
  } catch (e) {
    throw new PasskeyError(403, `The device's answer could not be checked (${e instanceof Error ? e.message : 'unknown'}).`);
  }
  if (!v.verified) throw new PasskeyError(403, 'The device did not confirm it.');
  await pool.query(`update driver_passkeys set counter = $2, last_used_at = now() where id = $1`, [p.id, v.authenticationInfo.newCounter]);
  return p.name;
}
