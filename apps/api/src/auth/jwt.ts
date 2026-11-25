import jwt from 'jsonwebtoken';
import { randomBytes } from 'node:crypto';
import type { Role } from '@puriflow/shared';

export interface AccessTokenClaims {
  sub: string; // driver id
  name: string;
  role: Role;
  vehicleRegistration?: string;
  vehicleVerified?: boolean;
  /** Refresh session id this access token was issued under — checked on every authenticated
   * request so revoking the session (e.g. a newer login elsewhere) takes effect immediately,
   * not just at the access token's next 15-minute refresh. */
  sid?: string;
  /** Ops v192.11: a worker's view opened by Management — the manager's name. The session is read-only. */
  viewBy?: string;
}

/* v161 (Ops' OWASP review): the signing secrets are Render's (render.yaml: generateValue). A secret written in the
   code is known to everyone who can read it, so on a live server it is never used: a missing one is made at random
   when the server starts (everyone signs in again after a restart) and the log says to set it. The written ones are
   for a computer running the app locally. */
const live = process.env.NODE_ENV === 'production' || process.env.RENDER === 'true';
function secret(key: string, local: string): string {
  const v = (process.env[key] ?? '').trim();
  if (v) return v;
  if (!live) return local;
  console.error(`[auth] ${key} is not set: a secret was made for this start only. Set it on this service in Render.`);
  return randomBytes(48).toString('base64url');
}
const ACCESS_SECRET = secret('JWT_ACCESS_SECRET', 'dev-access-secret');
const REFRESH_SECRET = secret('JWT_REFRESH_SECRET', 'dev-refresh-secret');
/** Said once at start: where the secrets came from, never their values. */
export const signingSecretsLine = () =>
  `[auth] signing secrets: ${(process.env.JWT_ACCESS_SECRET ?? '').trim() && (process.env.JWT_REFRESH_SECRET ?? '').trim() ? 'set' : live ? 'MADE AT START — set JWT_ACCESS_SECRET and JWT_REFRESH_SECRET in Render' : 'local'}`;
/* Only the one algorithm these are signed with is accepted. */
const ALG = ['HS256'] as jwt.Algorithm[];

export function signAccessToken(claims: AccessTokenClaims): string {
  return jwt.sign(claims, ACCESS_SECRET, { expiresIn: '15m', algorithm: 'HS256' });
}

export function verifyAccessToken(token: string, opts: { ignoreExpiration?: boolean } = {}): AccessTokenClaims {
  return jwt.verify(token, ACCESS_SECRET, { algorithms: ALG, ...opts }) as AccessTokenClaims;
}

export function signRefreshToken(driverId: string, sessionId: string): string {
  return jwt.sign({ sub: driverId, sid: sessionId }, REFRESH_SECRET, { expiresIn: '7d', algorithm: 'HS256' });
}

export function verifyRefreshToken(token: string): { sub: string; sid: string } {
  return jwt.verify(token, REFRESH_SECRET, { algorithms: ALG }) as { sub: string; sid: string };
}
