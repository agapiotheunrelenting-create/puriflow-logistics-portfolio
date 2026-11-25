import { create } from 'zustand';
import { Capacitor, registerPlugin } from '@capacitor/core';
import type { BackgroundGeolocationPlugin } from '@capacitor-community/background-geolocation';
import { setDuty, sendPosition } from '../api/endpoints';
import { keepFix, keptFixes, newFixId, sendKeptFixes } from './fixQueue';

/* ── Inside the native Android app ──────────────────────────────────
   When the site runs inside the Capacitor shell (apps/android), the
   phone's GPS comes through @capacitor-community/background-geolocation
   instead of the browser's watchPosition: a foreground service keeps
   the fixes coming with another app in front or the screen locked, the
   one thing a web app cannot do. The plugin is registered by name, so
   this file also runs unchanged in a plain browser, where it is never
   called. */
const BackgroundGeolocation = registerPlugin<BackgroundGeolocationPlugin>('BackgroundGeolocation');
const isNative = () => Capacitor.isNativePlatform();
import { useSummaryStore } from './summaryStore';
import { useAuthStore } from './authStore';
import { isDesktop } from './device';
import { rates } from './dataSaver';

/* ── Cadence (the office, 27 and 30 September: less lag) ────────────
   On the move a fix goes up every 5 s — the office's map reads every
   5 s too, so the van on the map is typically 3–8 s behind the road.
   Standing still (under STILL_M from the last position sent: GPS
   wanders a few metres on its own) nothing new goes up but a heartbeat
   every 30 s, which says the phone is still there — a van parked at a
   stop does not write a row every 5 s for nothing. A fix much sharper
   than the last one sent goes up too, so the accuracy ring tightens.
   A poor fix (worse than POOR_ACCURACY_M) is not sent while a better one
   from the last minute exists — a bad fix jumping a street away is worse
   than none. */
/* With Data saver on (v105, state/dataSaver.ts) the moving rate is 30 s and
   the parked heartbeat a minute: read at each fix, so the switch takes
   effect on the next one. */
const MIN_PING_INTERVAL_MS = () => rates().moving;
const HEARTBEAT_MS = () => rates().parked;
const STILL_M = 8;
const POOR_ACCURACY_M = 100;
const GOOD_FIX_TTL_MS = 60_000;

/**
 * On-duty GPS sharing, held here for the life of the app rather than by
 * a screen. It used to live in a hook mounted by the Dashboard: leaving
 * the Dashboard for the run sheet unmounted it, which cleared the
 * position watch — sharing stopped the moment the driver started
 * working, while the office still read "on duty" against a fix that
 * never moved. Now the watch belongs to the module: it starts when the
 * driver goes on duty and stops only when they go off duty or sign out.
 *
 * Positions go up every 5 s while the van moves, every 30 s standing
 * still, while the browser is in the foreground. A
 * phone with its screen locked, or another app in front, stops
 * reporting — a limit of a web app, not of this code — so the screen is
 * kept awake while on duty (Wake Lock, where the phone allows it), the
 * last fix is flushed the moment the app goes to the background, and
 * the office's screen shows how old each fix is.
 */
interface DutyState {
  on: boolean;
  lat: number | null;
  lng: number | null;
  acc: number | null;
  err: string;
  /** When the phone last gave a fix, and what the server said to the last send. */
  lastFixAt: number | null;
  lastSend: { at: number; ok: boolean; status: number } | null;
  /** V10.1 A1: positions taken with no signal, kept on the phone until they can be sent. */
  kept: number;
  toggle: () => Promise<void>;
  stop: () => Promise<void>;
}

let watchId: number | null = null;
/* The native watcher's id, when the site runs inside the Android app. */
let nativeWatcher: string | null = null;
let lastSent = 0;
let lastSentAt: { lat: number; lng: number; acc: number | null } | null = null;
let lastGood: { lat: number; lng: number; acc: number | null; at: number } | null = null;
let heartbeat: ReturnType<typeof setInterval> | null = null;
let wakeLock: { release: () => Promise<void>; addEventListener?: (t: string, f: () => void) => void } | null = null;

/* Metres between two fixes — equirectangular, plenty for a few metres. */
function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const x = toRad(b.lng - a.lng) * Math.cos(toRad((a.lat + b.lat) / 2));
  const y = toRad(b.lat - a.lat);
  return Math.sqrt(x * x + y * y) * 6_371_000;
}

/* The screen stays on while on duty, where the phone allows it (Android
   Chrome, iPhone from iOS 16.4). Released off duty; re-taken when the app
   comes back to the front, since the phone drops it on its own. */
async function keepAwake() {
  try {
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<typeof wakeLock> } };
    if (!nav.wakeLock || document.visibilityState !== 'visible') return;
    wakeLock = await nav.wakeLock.request('screen');
    wakeLock?.addEventListener?.('release', () => { wakeLock = null; });
  } catch {
    wakeLock = null;
  }
}
async function letSleep() {
  try { await wakeLock?.release(); } catch { /* already released */ }
  wakeLock = null;
}
/* A fix that arrives inside the 5 s window is not dropped: it is held
   and sent when the window ends, so a van that moved and then stood
   still (no further fixes) still reports where it stopped. Before this
   the last fix of a move was lost until the next one arrived. */
let held: { lat: number; lng: number; acc: number | null } | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function clearWatch() {
  if (watchId != null && navigator.geolocation) navigator.geolocation.clearWatch(watchId);
  watchId = null;
  if (nativeWatcher) { const id = nativeWatcher; nativeWatcher = null; void BackgroundGeolocation.removeWatcher({ id }).catch(() => undefined); }
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = null;
  held = null;
  if (heartbeat) clearInterval(heartbeat);
  heartbeat = null;
  lastSentAt = null;
  lastGood = null;
  void letSleep();
}

/* V10.1 A1: a fix that could not go (no signal, the server busy for a moment, signed out with a fix in hand) is kept on
   the phone and sent later with the time it was taken; one the server refused as wrong (400), or a manager's read-only
   view, is not. */
const keepable = (e: { status?: number; code?: string }) => e?.status !== 400 && e?.code !== 'view_only';
let lastKeptTry = 0;
function sendKept() {
  const driverId = useAuthStore.getState().driver?.id;
  if (!driverId) return;
  lastKeptTry = Date.now();
  /* The count shown is read from what the phone holds once the send is over (a fix kept meanwhile is counted too). */
  void sendKeptFixes(driverId).then(() => useDutyStore.setState({ kept: keptFixes(driverId) }));
}

function send(lat: number, lng: number, acc: number | null) {
  lastSent = Date.now();
  lastSentAt = { lat, lng, acc };
  /* Stage C (M2): the van it was taken in goes with it (kept fixes sent later count for that van, not the next one). */
  const fix = { lat, lng, accuracyM: acc, at: new Date().toISOString(), fixId: newFixId(), vehicle: useAuthStore.getState().vehicleRegistration ?? null };
  const driverId = useAuthStore.getState().driver?.id ?? null;
  sendPosition(fix)
    .then(() => {
      useDutyStore.setState({ lastSend: { at: Date.now(), ok: true, status: 204 } });
      /* The signal is back: what was kept goes now, oldest first. */
      if (useDutyStore.getState().kept > 0) sendKept();
    })
    .catch((e: { status?: number; code?: string }) => {
      useDutyStore.setState({ lastSend: { at: Date.now(), ok: false, status: e?.status ?? 0 } });
      if (driverId && keepable(e)) useDutyStore.setState({ kept: keepFix(driverId, fix) });
    });
}

function report(lat: number, lng: number, acc: number | null) {
  const now = Date.now();
  /* A poor fix is held back while a good one from the last minute exists. */
  if (acc !== null && acc > POOR_ACCURACY_M && lastGood && now - lastGood.at < GOOD_FIX_TTL_MS) return;
  if (acc === null || acc <= POOR_ACCURACY_M) lastGood = { lat, lng, acc, at: now };
  const moved = lastSentAt ? metres(lastSentAt, { lat, lng }) : Infinity;
  const since = now - lastSent;
  const sharper = acc !== null && lastSentAt?.acc != null && acc < lastSentAt.acc / 2;
  /* Standing still: only the heartbeat (or a much sharper fix) goes up. */
  if (moved < STILL_M && !sharper) {
    if (since >= HEARTBEAT_MS()) send(lat, lng, acc);
    return;
  }
  const wait = MIN_PING_INTERVAL_MS() - since;
  /* Moving: on the 5 s mark. The first fix of a move after standing
     still goes at once (the last send is then more than 5 s old). */
  if (wait <= 0) {
    held = null;
    if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
    send(lat, lng, acc);
    return;
  }
  /* Inside the 5 s: held, and the latest held fix goes at the mark — a
     van that moved and then stopped still reports where it stopped. */
  held = { lat, lng, acc };
  if (!flushTimer) {
    flushTimer = setTimeout(() => {
      flushTimer = null;
      if (held && watchId != null) { const h = held; held = null; send(h.lat, h.lng, h.acc); }
    }, Math.max(0, wait));
  }
}

/* Standing still the watch goes quiet; a heartbeat every 30 s repeats
   the last position SENT so the office sees the phone is still there,
   not a van that vanished. Not the last good fix (debug pass, v73): after
   a minute of only poor fixes the van's latest position went up as a
   poor one, and repeating an older good fix would have put the van back
   where it was minutes before. */
function startHeartbeat() {
  if (heartbeat) clearInterval(heartbeat);
  heartbeat = setInterval(() => {
    if (watchId == null || !lastSentAt) return;
    if (Date.now() - lastSent >= HEARTBEAT_MS()) send(lastSentAt.lat, lastSentAt.lng, lastSentAt.acc);
  }, 5000);
}

/* Going to the background (another app in front, the screen locking):
   the last fix goes out now with keepalive, so the office has the van's
   last position rather than one from up to 5 s before. Coming back:
   the screen lock is re-taken. */
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      if (watchId != null && held) { const h = held; held = null; if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; } send(h.lat, h.lng, h.acc); }
    } else if (watchId != null) {
      void keepAwake();
    }
  });
}


/* v159 (the owner, 22 October: "if the app or the phone locks they must not get signed out"): the phone closing
   the app while it is locked is not the driver going off duty. On a phone or tablet "on duty" is kept on the device,
   for the driver who went on duty; opened again, the app carries on sharing the van's position (resume). Off duty,
   logging out, or another driver signing in on the phone clears it. */
const DUTY_KEY = 'pf-duty-on';
const keepDuty = (driverId: string | null) => {
  try {
    if (driverId && !isDesktop()) localStorage.setItem(DUTY_KEY, driverId);
    else localStorage.removeItem(DUTY_KEY);
  } catch { /* storage blocked: the driver taps Go on duty again */ }
};
const keptDutyFor = () => { try { return localStorage.getItem(DUTY_KEY); } catch { return null; } };

export const useDutyStore = create<DutyState>((set, get) => ({
  on: false,
  lat: null,
  lng: null,
  acc: null,
  err: '',
  lastFixAt: null,
  lastSend: null,
  kept: 0,
  stop: async () => {
    clearWatch();
    keepDuty(null);
    set({ on: false });
    useSummaryStore.getState().setGpsOn(false);
    await setDuty(false).catch(() => undefined);
  },
  toggle: async () => {
    if (get().on) {
      await get().stop();
      return;
    }
    if (!navigator.geolocation && !isNative()) {
      set({ err: 'This device does not provide location services.' });
      return;
    }
    set({ err: '' });
    await setDuty(true).catch(() => undefined);
    keepDuty(useAuthStore.getState().driver?.id ?? null);
    set({ on: true });
    useSummaryStore.getState().setGpsOn(true);
    clearWatch();
    lastSent = 0;
    void keepAwake();
    startHeartbeat();
    if (isNative()) {
      /* The Android app: a foreground service with its own notification
         keeps the GPS running in the background. watchId is a marker so
         the send path treats the watch as live. */
      watchId = -1;
      try {
        nativeWatcher = await BackgroundGeolocation.addWatcher(
          {
            backgroundTitle: 'Puriflow Logistics — on duty',
            backgroundMessage: 'Sharing the van\'s position with the office. Go off duty in the app to stop.',
            requestPermissions: true,
            stale: false,
            distanceFilter: 10
          },
          (location, error) => {
            if (error) {
              if (error.code === 'NOT_AUTHORIZED') {
                keepDuty(null);
                set({ on: false, err: 'Location permission was declined. Tracking needs the driver to allow location access, "all the time" for the background.' });
                useSummaryStore.getState().setGpsOn(false);
                clearWatch();
                void setDuty(false).catch(() => undefined);
                return;
              }
              set({ err: 'Waiting for a location fix…' });
              return;
            }
            if (!location) return;
            set({ lat: location.latitude, lng: location.longitude, acc: location.accuracy ?? null, err: '', lastFixAt: Date.now() });
            report(location.latitude, location.longitude, location.accuracy ?? null);
          }
        );
      } catch {
        set({ err: 'The phone\'s location service could not be started. Location sharing continues through the browser.' });
        watchId = null;
      }
      if (nativeWatcher) return;
    }
    watchId = navigator.geolocation.watchPosition(
      (p) => {
        set({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, err: '', lastFixAt: Date.now() });
        report(p.coords.latitude, p.coords.longitude, p.coords.accuracy ?? null);
      },
      (e) => {
        /* Only a refused permission ends the sharing. A fix that is slow
           (code 3, the 20 s timeout) or unavailable for a moment (code 2:
           a basement, a tunnel) is reported and waited out — the watch
           keeps going and the next fix clears the message. Turning the
           driver off duty for it, as this used to, ended sharing on any
           quiet twenty seconds. */
        if (e.code === 1) {
          keepDuty(null);
          set({ on: false, err: 'Location permission was declined. Tracking needs the driver to allow location access.' });
          useSummaryStore.getState().setGpsOn(false);
          clearWatch();
          void setDuty(false).catch(() => undefined);
          return;
        }
        set({ err: e.code === 2 ? 'No location fix at the moment — sharing continues when there is one.' : 'Waiting for a location fix…' });
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 }
    );
  }
}));

/** v159: opened again on the phone that was on duty, by the same driver: carry on sharing the position. */
export function resumeDuty(driverId: string | undefined): void {
  if (!driverId || useDutyStore.getState().on) return;
  const kept = keptDutyFor();
  if (!kept) return;
  if (kept !== driverId) { keepDuty(null); return; }
  void useDutyStore.getState().toggle();
}

/* Signing out ends the sharing without a word to the server (there is no
   token left to say it with); the duty flag clears on the next sign-in. */
/* V10.1 A1: opened with a driver already signed in (the app reopened, the phone restarted): what was kept is counted
   and sent once the app has settled. */
{
  const first = useAuthStore.getState().driver?.id;
  if (first) {
    useDutyStore.setState({ kept: keptFixes(first) });
    if (useDutyStore.getState().kept > 0) setTimeout(sendKept, 3000);
  }
}

/* V10.1 A1: the phone says the network is back — the kept positions go at once. Tried again every 30 s too, on duty
   or not (a driver who went off duty with positions kept): what the phone holds decides, never the count on screen. */
if (typeof window !== 'undefined') {
  window.addEventListener('online', sendKept);
  setInterval(() => { if (Date.now() - lastKeptTry >= 30_000) sendKept(); }, 10_000);
}

useAuthStore.subscribe((now, before) => {
  /* V10.1 A1: signed in (again): the positions kept for this driver on this phone are counted and sent. */
  if (now.driver && now.driver.id !== before.driver?.id) {
    useDutyStore.setState({ kept: keptFixes(now.driver.id) });
    if (useDutyStore.getState().kept > 0) sendKept();
  }
  if (before.driver && !now.driver) {
    /* Logged out (or this tab gave way to another, v159: that one keeps the duty). */
    if (now.endedReason !== 'opened-elsewhere') keepDuty(null);
    clearWatch();
    useDutyStore.setState({ on: false, lat: null, lng: null, acc: null, err: '', lastFixAt: null, lastSend: null, kept: 0 });
    useSummaryStore.getState().setGpsOn(false);
  }
});
