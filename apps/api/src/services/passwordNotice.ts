import { reportToOps } from './opsEvents.js';

/**
 * v161 (the owner, 22 October: no copy of a password is kept, in either app) — what is left of v136's vault: the
 * office is told when a login chooses or keeps a password ("I must be aware of any new passwords"), and nothing of
 * the password goes with it. A reset or a new login is told already (routes/management.ts).
 */
export function tellOfficePassword(who: { login_code: string; name: string; role: string }, how: 'chosen' | 'kept' | 'reset by email'): void {
  void reportToOps({ kind: 'password-kept', loginCode: who.login_code, name: who.name, role: who.role, how, at: new Date().toISOString() });
}
