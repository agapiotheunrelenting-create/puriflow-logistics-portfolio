/**
 * A desktop — a fine pointer, no touch — or a phone or tablet. The office's rules for a session differ by device,
 * not by intent: a shared office computer signs out on a refresh (refreshGuard); a driver's phone or tablet keeps
 * the session through a refresh, a lock, and the phone closing the app in the background (authStore, v159).
 */
export function isDesktop(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  const finePointer = window.matchMedia('(pointer: fine)').matches;
  const noTouch = !window.matchMedia('(any-pointer: coarse)').matches;
  return finePointer && noTouch;
}

/* ── 25 October: this phone's own id ──────────────────────────────────
   A driver's or technician's login stays on the first phone that signs in with it (the server's driver_devices);
   the phone names itself once, keeps the name, and sends it with every sign-in. A reinstalled app, or storage
   cleared, is a new phone to the server — Management releases the old one in Team logins. */
const DEVICE_KEY = 'puriflow:device';
let memoryId: string | null = null;
export function deviceId(): string {
  try { const kept = localStorage.getItem(DEVICE_KEY); if (kept && kept.length >= 8) return kept; } catch { /* nothing kept */ }
  if (!memoryId) {
    memoryId = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }
  try { localStorage.setItem(DEVICE_KEY, memoryId); } catch { /* kept for this visit only */ }
  return memoryId;
}
/** Words for this device, as Team logins shows it ("Android phone"). */
export function deviceWords(): string {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Android phone' : 'Android tablet';
  if (/Macintosh/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows computer';
  return 'This device';
}
