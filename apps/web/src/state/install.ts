import { create } from 'zustand';
import { Capacitor } from '@capacitor/core';

/* ── Installing the app: offered only when it can be, never when it is ──
   The office, 30 September: "provide intelligent download option in home
   screen or as a pop up — if the app is downloaded already it will not
   display that option."

   Installed already — any one of these, and nothing is offered:
     · the page is running as the app (display-mode standalone or
       fullscreen; navigator.standalone on an iPhone);
     · it is the Play Store build (opened by Android with an
       android-app:// referrer) or the native Android build (Capacitor);
     · the browser says the app, or its Play Store build, is on this
       device (getInstalledRelatedApps, Android and desktop Chrome);
     · this browser installed it (appinstalled) — cleared again the
       moment the browser offers to install it, because Chrome offers
       only when it is not installed (so an uninstall is noticed).
   Offered — only where there is a real way to do it:
     · Chrome, Edge, Samsung Internet: the browser's own install, one tap;
     · iPhone and iPad Safari: the two steps (Share → Add to Home Screen),
       because Safari has no install button to press for them.
   "Not now" puts it away for a week. */

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const SNOOZE_KEY = 'pf-install-snoozed-until';
const INSTALLED_KEY = 'pf-installed';
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string | null) => {
  try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* private mode */ }
};

export function runningAsApp(): boolean {
  if (typeof window === 'undefined') return false;
  const mm = (q: string) => typeof window.matchMedia === 'function' && window.matchMedia(q).matches;
  const nav = navigator as Navigator & { standalone?: boolean };
  return mm('(display-mode: standalone)') || mm('(display-mode: fullscreen)') || mm('(display-mode: minimal-ui)')
    || nav.standalone === true
    || document.referrer.startsWith('android-app://')
    || Capacitor.isNativePlatform();
}

/** iPhone or iPad in Safari — where installing is two steps by hand. */
export function isIosSafari(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  return ios && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
}

/** Which install steps fit this device when the browser offers no button (the install page). */
export type InstallDevice = 'ios-safari' | 'ios-other' | 'android' | 'desktop';
export function installDevice(): InstallDevice {
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (ios) return isIosSafari() ? 'ios-safari' : 'ios-other';
  if (/Android/.test(ua)) return 'android';
  return 'desktop';
}

interface InstallState {
  /** The browser's own install, held from the moment it was offered. */
  deferred: InstallPromptEvent | null;
  installed: boolean;
  snoozedUntil: number;
  install: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
  snooze: () => void;
}

export const useInstallStore = create<InstallState>((set, get) => ({
  deferred: null,
  installed: runningAsApp() || read(INSTALLED_KEY) === '1',
  snoozedUntil: Number(read(SNOOZE_KEY) || 0),
  install: async () => {
    const d = get().deferred;
    if (!d) return 'unavailable';
    await d.prompt();
    const { outcome } = await d.userChoice.catch(() => ({ outcome: 'dismissed' as const }));
    /* The browser offers its install once per event. */
    set({ deferred: null });
    if (outcome === 'accepted') {
      write(INSTALLED_KEY, '1');
      set({ installed: true });
    } else {
      get().snooze();
    }
    return outcome;
  },
  snooze: () => {
    const until = Date.now() + WEEK_MS;
    write(SNOOZE_KEY, String(until));
    set({ snoozedUntil: until });
  }
}));

/** What to offer right now: the browser's install, the iPhone steps, or nothing. */
export type InstallOffer = 'prompt' | 'ios' | null;
export function installOffer(s: Pick<InstallState, 'deferred' | 'installed' | 'snoozedUntil'>, now = Date.now()): InstallOffer {
  if (s.installed || runningAsApp()) return null;
  if (s.snoozedUntil > now) return null;
  if (s.deferred) return 'prompt';
  if (isIosSafari()) return 'ios';
  return null;
}

/* Listening from the first moment the page loads (imported by main.tsx):
   the browser offers the install once, early, and a screen that starts
   listening later has missed it. */
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    /* Offered, so not installed — whatever this browser remembered. */
    write(INSTALLED_KEY, null);
    useInstallStore.setState({ deferred: e as InstallPromptEvent, installed: runningAsApp() });
  });
  window.addEventListener('appinstalled', () => {
    write(INSTALLED_KEY, '1');
    useInstallStore.setState({ installed: true, deferred: null });
  });
  /* The Play Store build, or the app itself, already on this device. */
  const nav = navigator as Navigator & { getInstalledRelatedApps?: () => Promise<unknown[]> };
  if (typeof nav.getInstalledRelatedApps === 'function') {
    nav.getInstalledRelatedApps()
      .then((apps) => { if (Array.isArray(apps) && apps.length) useInstallStore.setState({ installed: true }); })
      .catch(() => undefined);
  }
}
