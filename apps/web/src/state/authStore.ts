import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import type { Role } from '@puriflow/shared';
import type { FirstUse } from '../api/endpoints';
import { greetingForSignIn } from './greeting';
import { isDesktop } from './device';

export interface AuthDriver {
  id: string;
  name: string;
  role: Role;
  /** As typed at sign-in, for the password rule "not your login code". */
  loginCode?: string;
}

interface AuthState {
  accessToken: string | null;
  refreshToken: string | null;
  driver: AuthDriver | null;
  vehicleVerified: boolean;
  vehicleRegistration: string | null;
  /** The home screen's greeting: picked at sign-in, kept for the session. */
  greeting: string | null;
  /** Why the last session ended, so the login screen can explain it rather than just appearing. */
  endedReason: EndedReason | null;
  /** Signed in with a password somebody else set: the app goes no further until they choose their own. */
  mustChoosePassword: boolean;
  /** v136: the undertaking and their email, before the app opens. */
  firstUse: FirstUse | null;
  /** Ops v192.11: a worker's view opened by a manager on this device — read-only, for an hour. The manager's own
      session waits in this tab (VIEW_RETURN_KEY) and comes back on Close or when the hour is up. */
  viewing: Viewing | null;
  beginView: (args: { accessToken: string; refreshToken: string; driver: AuthDriver; by: string; until: string }) => void;
  /** Back to the manager's own session; false when there was none to go back to (then signed out). */
  endView: () => boolean;
  setSession: (args: { accessToken: string; refreshToken: string; driver: AuthDriver; mustChoosePassword?: boolean; firstUse?: FirstUse | null }) => void;
  setFirstUse: (f: FirstUse | null) => void;
  setAccessToken: (accessToken: string, vehicleVerified?: boolean, vehicleRegistration?: string) => void;
  choseOwnPassword: () => void;
  clear: () => void;
  endSession: (reason: EndedReason) => void;
}

export const AUTH_KEY = 'puriflow-auth';
/** Ops v192.11: the manager's own session while a worker's view is open in this tab. This tab's own only. */
export const VIEW_RETURN_KEY = 'puriflow-view-return';
export interface Viewing { by: string; until: string; name: string; role: Role }
type Kept = Pick<AuthState, 'accessToken' | 'refreshToken' | 'driver' | 'vehicleVerified' | 'vehicleRegistration' | 'greeting'>;

export type EndedReason = 'opened-elsewhere' | 'refreshed' | 'signed-out';

/* v159 (the owner, 22 October: "if the app or the phone locks they must not get signed out"). sessionStorage is the
   one tab's own, and a phone that closes the app while it is locked (iOS does, for an app on the home screen; Android
   under memory pressure) takes it with it: the driver came back to the sign-in screen mid-round. On a phone or tablet
   the session is also kept in localStorage, read when the tab's own copy is gone; signing out clears both. An office
   computer keeps the tab's copy only, so a refresh or a copied link there still asks for the password. */
const sessionKeep: StateStorage = {
  getItem: (name) => {
    try {
      return sessionStorage.getItem(name) ?? (isDesktop() ? null : localStorage.getItem(name));
    } catch {
      return null;
    }
  },
  setItem: (name, value) => {
    try { sessionStorage.setItem(name, value); } catch { /* a private window */ }
    if (!isDesktop()) {
      try { localStorage.setItem(name, value); } catch { /* storage full or blocked: the tab's copy still holds */ }
    }
  },
  removeItem: (name) => {
    try { sessionStorage.removeItem(name); } catch { /* nothing kept */ }
    try { localStorage.removeItem(name); } catch { /* nothing kept */ }
  }
};

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      accessToken: null,
      refreshToken: null,
      driver: null,
      vehicleVerified: false,
      vehicleRegistration: null,
      greeting: null,
      endedReason: null,
      mustChoosePassword: false,
      firstUse: null,
      viewing: null,
      setFirstUse: (firstUse) => set({ firstUse }),
      beginView: ({ accessToken, refreshToken, driver, by, until }) =>
        set((s) => {
          const kept: Kept = { accessToken: s.accessToken, refreshToken: s.refreshToken, driver: s.driver,
            vehicleVerified: s.vehicleVerified, vehicleRegistration: s.vehicleRegistration, greeting: s.greeting };
          try { sessionStorage.setItem(VIEW_RETURN_KEY, JSON.stringify(kept)); } catch { /* a private window: Close signs out */ }
          return { accessToken, refreshToken, driver, vehicleVerified: true, vehicleRegistration: null, greeting: s.greeting,
            mustChoosePassword: false, firstUse: null, endedReason: null,
            viewing: { by, until, name: driver.name, role: driver.role } };
        }),
      endView: () => {
        let kept: Kept | null = null;
        try { kept = JSON.parse(sessionStorage.getItem(VIEW_RETURN_KEY) || 'null'); } catch { kept = null; }
        try { sessionStorage.removeItem(VIEW_RETURN_KEY); } catch { /* nothing kept */ }
        if (kept?.refreshToken && kept.driver) {
          set({ ...kept, viewing: null, mustChoosePassword: false, firstUse: null, endedReason: null });
          return true;
        }
        set({ accessToken: null, refreshToken: null, driver: null, vehicleVerified: false, vehicleRegistration: null,
          mustChoosePassword: false, firstUse: null, viewing: null, endedReason: 'signed-out' });
        return false;
      },
      setSession: ({ accessToken, refreshToken, driver, mustChoosePassword, firstUse }) =>
        set({
          accessToken,
          refreshToken,
          driver,
          greeting: greetingForSignIn(driver),
          vehicleVerified: driver.role === 'management',
          vehicleRegistration: null,
          endedReason: null,
          mustChoosePassword: !!mustChoosePassword,
          firstUse: firstUse ?? null,
          viewing: null
        }),
      setAccessToken: (accessToken, vehicleVerified, vehicleRegistration) =>
        set((s) => ({
          accessToken,
          vehicleVerified: vehicleVerified ?? s.vehicleVerified,
          vehicleRegistration: vehicleRegistration ?? s.vehicleRegistration
        })),
      choseOwnPassword: () => set({ mustChoosePassword: false }),
      clear: () =>
        set({ accessToken: null, refreshToken: null, driver: null, vehicleVerified: false, vehicleRegistration: null, mustChoosePassword: false, firstUse: null, viewing: null }),
      endSession: (reason) =>
        set({
          accessToken: null,
          refreshToken: null,
          driver: null,
          vehicleVerified: false,
          vehicleRegistration: null,
          mustChoosePassword: false,
          firstUse: null,
          viewing: null,
          endedReason: reason
        })
    }),
    {
      name: AUTH_KEY,
      // sessionStorage first: on an office computer it is the only copy, so pasting the app URL into a
      // new window opens a login screen. On a phone or tablet localStorage keeps a copy too (sessionKeep,
      // v159): the phone closing the app while it is locked is not the driver leaving.
      storage: createJSONStorage(() => sessionKeep)
    }
  )
);
