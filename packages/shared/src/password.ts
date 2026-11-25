import { guessable } from './guessable.js';

/**
 * The rule for a password a worker chooses for themselves — the same rule
 * as Puriflow Ops (api/src/auth/password.ts there), so the office does not
 * have to remember two. Checked on the phone as they type and again by the
 * server, which has the last word.
 */
/** v161 (OWASP, the owner's answer of 22 October): eight at least; 72 at most, because bcrypt reads no further than
 *  that. A password set before stays good until it is next changed: signing in never checks it against this rule. */
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 72;

export function passwordProblem(plain: string, loginCode?: string): string | null {
  if (plain.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`;
  if (plain.length > PASSWORD_MAX) return `That is longer than ${PASSWORD_MAX} characters.`;
  if (guessable(plain)) return 'That password is one of the first anyone tries.';
  if (loginCode && plain.toLowerCase().includes(loginCode.trim().toLowerCase())) {
    return 'The password cannot contain your login code.';
  }
  return null;
}
