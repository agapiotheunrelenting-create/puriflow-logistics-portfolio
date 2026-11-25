import { useEffect } from 'react';
import { create } from 'zustand';

interface ChromeState {
  kicker: string;
  title: string;
  showBack: boolean;
  setHeader: (kicker: string, title: string, showBack: boolean) => void;
}

export const useChromeStore = create<ChromeState>((set) => ({
  kicker: '',
  title: '',
  showBack: false,
  setHeader: (kicker, title, showBack) => set({ kicker, title, showBack })
}));

export function useHeader(kicker: string, title: string, showBack = true) {
  const setHeader = useChromeStore((s) => s.setHeader);
  useEffect(() => {
    setHeader(kicker, title, showBack);
  }, [kicker, title, showBack, setHeader]);
}
