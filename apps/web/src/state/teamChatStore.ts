import { useEffect } from 'react';
import { create } from 'zustand';
import { getTeamChatUnread } from '../api/endpoints';
import { useAuthStore } from './authStore';
import { useRates } from './dataSaver';

/* Team chat (Ops v99, §17): how many messages are new to this person. */
interface TeamChatState { unread: number; setUnread: (n: number) => void }
export const useTeamChatStore = create<TeamChatState>((set) => ({ unread: 0, setUnread: (n) => set({ unread: Math.max(0, n | 0) }) }));

/** Asked on sign-in, every minute (every 3 with Data saver on), and when the app comes back into view. */
export function useTeamChatUnread() {
  const signedIn = useAuthStore((s) => !!s.driver);
  const setUnread = useTeamChatStore((s) => s.setUnread);
  const every = useRates().badge;
  useEffect(() => {
    if (!signedIn) return undefined;
    let alive = true;
    const ask = async () => {
      if (document.hidden) return;
      try { const r = await getTeamChatUnread(); if (alive) setUnread(r.unread); } catch { /* offline: the next minute asks */ }
    };
    void ask();
    const t = window.setInterval(ask, every);
    const back = () => { if (!document.hidden) void ask(); };
    document.addEventListener('visibilitychange', back);
    return () => { alive = false; window.clearInterval(t); document.removeEventListener('visibilitychange', back); };
  }, [signedIn, setUnread, every]);
}
