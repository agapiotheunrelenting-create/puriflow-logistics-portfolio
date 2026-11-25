import { useAppStore } from './appStore';

/**
 * Data saver (v105), like a streaming app's: the phone asks the server less
 * often, so a day on mobile data costs less. What it slows down, and to what
 * (the office's figures, 5 October):
 *
 *   the round and the order lists   every minute   → every 3 minutes
 *   Team chat, while it is open     every 5 s      → every 15 s
 *   the unread chat count           every minute   → every 3 minutes
 *   the van's position, moving      every 5 s      → every 30 s
 *   the van's position, parked      every 30 s     → every minute
 *
 * What it never touches: completing a delivery or a job card, the
 * signatures, Couldn't deliver, anything saved on the phone waiting to send,
 * opening a stop, notifications, sending a chat message. A list still
 * refreshes the moment the app comes back to the front, when the signal
 * returns, and after something saved on the phone has gone.
 */
export interface Rates { lists: number; chat: number; badge: number; moving: number; parked: number }

export const NORMAL: Rates = { lists: 60_000, chat: 5_000, badge: 60_000, moving: 5_000, parked: 30_000 };
export const SAVER: Rates = { lists: 180_000, chat: 15_000, badge: 180_000, moving: 30_000, parked: 60_000 };

/** The rates now, for code outside React (the position sharing). */
export const rates = (): Rates => (useAppStore.getState().dataSaver ? SAVER : NORMAL);

/** The rates, for a screen: it re-renders, and its timers restart, when the switch moves. */
export function useRates(): Rates {
  return useAppStore((s) => s.dataSaver) ? SAVER : NORMAL;
}
