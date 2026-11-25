import { useDutyStore } from '../state/dutyStore';

/**
 * Driver-side on-duty GPS control (Backend Spec.md §6). The watch itself
 * lives in state/dutyStore.ts for the life of the app; this is the
 * screen's view of it. Tracking runs only while the driver is on duty and
 * stops when they go off duty — both the client watcher and the
 * server-side duty flag. A browser tab stops reporting once the screen
 * locks; that's a known limit noted in the backend spec (native wrappers
 * are required for reliable background tracking) and is out of scope for
 * this web build.
 */
export function useDutyTracking() {
  const on = useDutyStore((s) => s.on);
  const lat = useDutyStore((s) => s.lat);
  const lng = useDutyStore((s) => s.lng);
  const acc = useDutyStore((s) => s.acc);
  const err = useDutyStore((s) => s.err);
  const toggle = useDutyStore((s) => s.toggle);
  const lastFixAt = useDutyStore((s) => s.lastFixAt);
  const lastSend = useDutyStore((s) => s.lastSend);
  const kept = useDutyStore((s) => s.kept);
  return { on, lat, lng, acc, err, toggle, lastFixAt, lastSend, kept };
}
