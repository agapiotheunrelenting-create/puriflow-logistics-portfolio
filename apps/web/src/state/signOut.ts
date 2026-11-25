import { logout } from '../api/endpoints';
import { useAuthStore } from './authStore';
import { useDutyStore } from './dutyStore';
import { usePendingCompletions } from './offlineQueue';
import { usePendingJobCards } from './jobCardOfflineQueue';

/** What this phone has not yet got to the office: completions and job-card work. */
export async function waitingToSend(): Promise<number> {
  await Promise.all([usePendingCompletions.getState().refresh(), usePendingJobCards.getState().refresh()]);
  return usePendingCompletions.getState().pending.length + usePendingJobCards.getState().pending.length;
}

/**
 * What to say before logging out, if anything: still on duty (the count of
 * what came back and the day's summary go when the driver goes off duty,
 * not when they log out), and work the phone has not sent yet.
 */
export async function logoutWarnings(): Promise<{ onDuty: boolean; lines: string[] }> {
  const lines: string[] = [];
  const onDuty = useDutyStore.getState().on;
  if (onDuty) {
    lines.push('You are still on duty. Logging out takes you off duty without the count of what came back or the day\'s summary — go off duty on Home first to send them.');
  }
  await waitingToSend().catch(() => 0);
  /* G1 (16 November): sent only when the person who did it signs in on this phone again — never under someone else's login. */
  const all = [...usePendingCompletions.getState().pending, ...usePendingJobCards.getState().pending];
  const n = all.filter((p) => !p.held && !p.refused).length;
  const refused = all.filter((p) => !p.held && p.refused).length;
  if (n > 0) {
    lines.push(n === 1
      ? '1 record has not reached the office yet. It stays on this phone and is sent when you sign in on this phone again.'
      : `${n} records have not reached the office yet. They stay on this phone and are sent when you sign in on this phone again.`);
  }
  if (refused > 0) {
    lines.push(refused === 1
      ? '1 record was refused by the server and stays on this phone. Phone the office.'
      : `${refused} records were refused by the server and stay on this phone. Phone the office.`);
  }
  return { onDuty, lines };
}

/**
 * Log out, on purpose.
 *
 *   · Off duty first, while the sign-in still works, so the office's map
 *     does not keep showing the van as on duty with a last position that
 *     grows older.
 *   · The server forgets the session, so the sign-in cannot be picked up
 *     again from this phone.
 *   · The phone forgets it too; the job copies kept for no signal go with
 *     it (offlineCopy.ts wipes them when the driver changes).
 *
 * Anything still waiting to send is NOT thrown away: it stays on the
 * phone and goes when the same person signs in on it again (G1: never
 * under someone else's login). The caller asks
 * before logging out when there is any (see waitingToSend).
 *
 * With no signal the server cannot be told; the phone still signs out,
 * and the session on the server lapses by itself.
 */
export async function signOut(): Promise<void> {
  /* Ops v192.11: in a worker's view, "log out" closes the view and the manager's own session comes back. */
  if (useAuthStore.getState().viewing) {
    const { refreshToken: viewToken } = useAuthStore.getState();
    if (viewToken) await logout(viewToken).catch(() => undefined);
    useAuthStore.getState().endView();
    return;
  }
  const duty = useDutyStore.getState();
  if (duty.on) await duty.stop().catch(() => undefined);
  const { refreshToken } = useAuthStore.getState();
  if (refreshToken) await logout(refreshToken).catch(() => undefined);
  useAuthStore.getState().endSession('signed-out');
}
