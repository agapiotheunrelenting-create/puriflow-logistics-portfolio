import { create } from 'zustand';

/*
 * Only registered devices (the owner, 14 November 2026; api: auth/deviceLock.ts). This device's own key, kept on the
 * device and sent with every call (X-Device-Key); the server hands a new device its key (X-Device-Key-Issued) when it
 * signs in, or in the code box's answer. With the lock on and this device not registered, the app shows only
 * "Sorry, you don't have access." (NoAccessScreen).
 */
const KEY = 'puriflow:device-key';
export function deviceKey(): string {
  try { return localStorage.getItem(KEY) ?? ''; } catch { return ''; }
}
export function keepDeviceKey(key: string) {
  try { localStorage.setItem(KEY, key); } catch { /* storage refused: the server asks again at the next sign-in */ }
}
/** The key the server handed this device, if it handed one with this answer. */
export function takeIssuedKey(res: Response) {
  const issued = res.headers.get('X-Device-Key-Issued');
  if (issued) keepDeviceKey(issued);
}

/** A refusal to a call sent with no key: if another call made at the same moment got this device registered, its
    key is on its way. Waits for it (ten seconds at most); true when it came, so the call is made again with it. */
export async function keyArrived(sent: string): Promise<boolean> {
  if (sent) return false;
  for (let i = 0; i < 50 && !deviceKey(); i += 1) await new Promise((r) => setTimeout(r, 200));
  return !!deviceKey();
}

export const useDeviceLock = create<{ refused: boolean; refuse: () => void }>((set) => ({
  refused: false,
  refuse: () => set({ refused: true })
}));
