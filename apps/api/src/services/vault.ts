import { createCipheriv, createHash, randomBytes } from 'node:crypto';

/**
 * Ops v192.11 — the owner's password manager (option B, the owner, 2 November: "Password manager, I choose B").
 *
 * A password the office ISSUES in Team logins (a new login's first one, a reset) goes to Puriflow Ops sealed, for
 * the owner's Settings → Passwords. Sealed here, under PASSWORD_VAULT_KEY (the same Render setting as Ops', in the
 * same format: AES-256-GCM, "v1.iv.tag.body"), so the plain password never travels and never sits in ops_events.
 * Nothing is kept in this app. Without the key nothing is sealed and the office is told of the reset as before.
 * A password a person chooses for themselves is never sent (services/passwordNotice.ts says only that they chose).
 */
function key(): Buffer | null {
  const raw = (process.env.PASSWORD_VAULT_KEY ?? '').trim();
  return raw.length >= 16 ? createHash('sha256').update(raw).digest() : null;
}
export const vaultOn = () => key() !== null;

/** The sealed text for Ops, or undefined when the key is not set here. */
export function sealForOffice(plain: string): string | undefined {
  const k = key();
  if (!k) return undefined;
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', k, iv);
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), body.toString('base64')].join('.');
}
