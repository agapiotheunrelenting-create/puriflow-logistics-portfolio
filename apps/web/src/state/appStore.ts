import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type ThemeMode = 'light' | 'dark' | 'system';
export type NavApp = 'maps' | 'waze';

interface AppState {
  theme: ThemeMode;
  navApp: NavApp;
  /** Data saver (v105): the lists, the chat and the van's position are asked
      for less often. Nothing a delivery or a job card needs is held back. */
  dataSaver: boolean;
  /** v113 (DRV-05): a short chime when new work arrives while the app is open.
      The phone's own notification sound and Do Not Disturb are never overridden. */
  newWorkSound: boolean;
  setTheme: (t: ThemeMode) => void;
  setNewWorkSound: (on: boolean) => void;
  setNavApp: (n: NavApp) => void;
  setDataSaver: (on: boolean) => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      theme: 'system',
      navApp: 'maps',
      dataSaver: false,
      newWorkSound: true,
      /* Ops v99 (§9): the colours ease across while the theme changes. */
      setTheme: (theme) => { themeShift(); set({ theme }); },
      setNavApp: (navApp) => set({ navApp }),
      setDataSaver: (dataSaver) => set({ dataSaver }),
      setNewWorkSound: (newWorkSound) => set({ newWorkSound })
    }),
    { name: 'puriflow-app-prefs' }
  )
);

export function resolveThemeAttr(theme: ThemeMode): 'light' | 'dark' | undefined {
  if (theme === 'system') return undefined;
  return theme;
}

/* Ops v99 (§9): a third of a second's cross-fade of the colours, only while
   switching, and none for anyone whose phone asks for reduced motion. */
let shiftTimer: number | undefined;
export function themeShift() {
  try {
    if (typeof document === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return;
    const root = document.documentElement;
    root.classList.add('pf-theme-shift');
    window.clearTimeout(shiftTimer);
    shiftTimer = window.setTimeout(() => root.classList.remove('pf-theme-shift'), 420);
  } catch { /* switch without it */ }
}
