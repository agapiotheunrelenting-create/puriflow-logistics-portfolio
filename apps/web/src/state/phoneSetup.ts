import { Capacitor, registerPlugin } from '@capacitor/core';

/* ── This phone's settings for the app (V10.1 A1) ───────────────────
   Inside the Android app only (apps/android, PhoneSetupPlugin.java): what
   the phone allows the app — location "Allow all the time", battery not
   optimised, notifications on — and the phone's own questions to change
   them. The three settings the leading driver apps have their drivers set
   (Onfleet, Detrack, FleetWatcher). An app installed before the plugin
   answers nothing (null), as does the website: no card then. */
export interface PhoneState {
  location: boolean;
  locationAlways: boolean;
  notifications: boolean;
  battery: boolean;
  sdk: number;
  maker: string;
  versionName?: string;
  versionCode?: number;
}

interface PhoneSetupPlugin {
  check(): Promise<PhoneState>;
  askLocation(): Promise<PhoneState>;
  askNotifications(): Promise<PhoneState>;
  askBattery(): Promise<PhoneState>;
  openSettings(): Promise<PhoneState>;
}

export const phoneSetup = registerPlugin<PhoneSetupPlugin>('PhoneSetup');

export const inAndroidApp = (): boolean => {
  try { return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android'; } catch { return false; }
};

export async function phoneState(): Promise<PhoneState | null> {
  if (!inAndroidApp()) return null;
  try { return await phoneSetup.check(); } catch { return null; }
}

export const phoneReady = (s: PhoneState): boolean => s.locationAlways && s.battery && s.notifications;
