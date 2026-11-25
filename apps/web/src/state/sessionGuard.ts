import { AUTH_KEY, useAuthStore } from './authStore';
import { isDesktop } from './device';

const CHANNEL_NAME = 'puriflow-session';

/** Stable for the life of this tab, so a tab never reacts to its own announcement. */
const INSTANCE_ID = Math.random().toString(36).slice(2) + Date.now().toString(36);

interface OpenedMessage {
  type: 'app-opened';
  from: string;
}

/**
 * One live session per device, enforced in the browser.
 *
 * Auth lives in sessionStorage so a copied link opened in a new tab or window starts signed out (on an office computer;
 * a phone or tablet also keeps it on the device, v159).
 * This closes the other half: the tab that *was* signed in gives way as soon as the app is opened
 * anywhere else on the same device, so a session can never be left running unattended in a window
 * someone forgot about while a second one is in use. Cross-device is covered server-side instead —
 * signing in revokes every other session for that account.
 */
export function startSessionGuard(): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => undefined;

  const channel = new BroadcastChannel(CHANNEL_NAME);

  channel.onmessage = (event: MessageEvent<OpenedMessage>) => {
    const message = event.data;
    if (!message || message.type !== 'app-opened' || message.from === INSTANCE_ID) return;
    if (!useAuthStore.getState().driver) return;
    /* v159: on a phone the session is also the device's (authStore): this tab gives way, the one in use keeps it. A
       tab in the background hears this only when it is opened again, long after; ending it must not sign out the
       tab the driver is using. */
    let kept: string | null = null;
    try { kept = isDesktop() ? null : localStorage.getItem(AUTH_KEY); } catch { /* nothing kept */ }
    useAuthStore.getState().endSession('opened-elsewhere');
    if (kept) {
      try { localStorage.setItem(AUTH_KEY, kept); } catch { /* the other tab writes it again on its next change */ }
    }
  };

  channel.postMessage({ type: 'app-opened', from: INSTANCE_ID } satisfies OpenedMessage);

  return () => channel.close();
}
