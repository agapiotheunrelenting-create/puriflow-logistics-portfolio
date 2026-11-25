import { deletePushSubscription, getPushKey, savePushSubscription } from '../api/endpoints';

/* ── Notifications on this phone ─────────────────────────────────────
   The app is opened from a link, not installed from a store, so its
   notifications come through the browser's push service. Turned on once
   per phone, from the Dashboard. Android: from the browser or the Home
   Screen icon. iPhone: only once the app is on the Home Screen (Share →
   Add to Home Screen), which is how Apple allows web apps to notify. */

export type PushState =
  | 'unsupported'      // this browser cannot do it at all
  | 'needs-home-screen' // an iPhone, from Safari: add the app to the Home Screen first
  | 'denied'           // the phone said no; changed only in the phone's settings
  | 'off'
  | 'on';

const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) && !(window as unknown as { MSStream?: unknown }).MSStream;
const standalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

export function pushSupported(): boolean {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

export async function pushState(): Promise<PushState> {
  if (!pushSupported()) return isIOS() && !standalone() ? 'needs-home-screen' : 'unsupported';
  if (isIOS() && !standalone()) return 'needs-home-screen';
  if (Notification.permission === 'denied') return 'denied';
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    return sub ? 'on' : 'off';
  } catch {
    return 'off';
  }
}

function keyBytes(base64url: string): Uint8Array {
  const padding = '='.repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + padding).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Asks the phone, subscribes, and leaves the subscription with the server. */
export async function enablePush(): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!pushSupported()) return { ok: false, reason: 'This browser cannot show notifications.' };
  setTurnedOff(false);
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return { ok: false, reason: 'The phone did not allow notifications.' };
  try {
    const { publicKey } = await getPushKey();
    const reg = await navigator.serviceWorker.ready;
    const existing = await reg.pushManager.getSubscription();
    const sub = existing ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) as BufferSource }));
    const json = sub.toJSON();
    if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) return { ok: false, reason: 'The phone gave no usable subscription.' };
    await savePushSubscription({ endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } });
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : 'Could not turn notifications on.' };
  }
}

/* v113 (DRV-04): turned off on purpose is remembered on this phone, so the
   re-sync below never turns notifications back on behind the person's back. */
const OFF_KEY = 'pf-push-turned-off';
const turnedOff = () => { try { return localStorage.getItem(OFF_KEY) === '1'; } catch { return false; } };
const setTurnedOff = (on: boolean) => { try { if (on) localStorage.setItem(OFF_KEY, '1'); else localStorage.removeItem(OFF_KEY); } catch { /* private mode */ } };

/**
 * v113 (DRV-04, the push audit): every time the app opens, a phone that has
 * allowed notifications re-files its subscription with the server, so:
 *  · the subscription follows whoever is signed in on this phone (a shared
 *    phone used to keep the first person's jobs coming);
 *  · one the browser renewed or dropped (it does, without telling anyone)
 *    is replaced instead of failing silently until somebody notices;
 *  · one made with an older server key is made again with the current one.
 * It asks the phone nothing, and does nothing if the person turned
 * notifications off here, or the phone has not allowed them.
 */
export async function resyncPush(): Promise<'on' | 'off' | 'skipped'> {
  if (!pushSupported() || Notification.permission !== 'granted' || turnedOff()) return 'skipped';
  if (isIOS() && !standalone()) return 'skipped';
  try {
    const { publicKey } = await getPushKey();
    const want = keyBytes(publicKey);
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    const raw = sub?.options?.applicationServerKey;
    const have = raw ? new Uint8Array(raw) : null;
    const sameKey = !!have && have.length === want.length && have.every((b, i) => b === want[i]);
    if (sub && !sameKey) { await sub.unsubscribe().catch(() => undefined); sub = null; }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: want as BufferSource });
    const json = sub.toJSON();
    if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) return 'off';
    await savePushSubscription({ endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } });
    return 'on';
  } catch {
    return 'off';
  }
}

export async function disablePush(): Promise<void> {
  setTurnedOff(true);
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (!sub) return;
    await deletePushSubscription(sub.endpoint).catch(() => undefined);
    await sub.unsubscribe();
  } catch {
    /* nothing to undo */
  }
}
