import { sendPositions, type PositionFix } from '../api/endpoints';

/* ── Positions kept while there is no signal (V10.1 A1) ─────────────
   The owner, 23 November 2026: "proper GPS … even if the phone is off" (a
   switched-off phone cannot be tracked by any app; a phone with no signal
   can). A fix that could not be sent — no signal, the server down for a
   moment — is kept here, on the phone, for the driver who was on duty, and
   sent with the time it was taken once a send works again. Each fix carries
   its own id, so one sent twice (an answer lost on the way back) is written
   once by the server. Kept up to two days (the server leaves out anything
   older). Kept for the driver who took them: another driver signing in on
   the phone does not send them (they wait for that driver, two days). */
const MAX = 5000;
const MAX_AGE_MS = 47 * 3_600_000;
const BATCH = 500;
/* Stage C (H1): while there is no signal, one position every 15 s (or after 250 m) is kept, not every 5 s, and a
   parked van's repeats only every 5 minutes — 5000 then hold a full working day and more. When even that is full, or
   the phone's storage is, the older half is thinned (every second one goes), never the morning dropped. */
const KEEP_EVERY_MS = 15_000;
const KEEP_AFTER_M = 250;
const PARKED_EVERY_MS = 5 * 60_000;
const PARKED_M = 25;
const keyFor = (driverId: string) => `pf-fixes:${driverId}`;

function read(driverId: string): PositionFix[] {
  try {
    const raw = localStorage.getItem(keyFor(driverId));
    const list = raw ? (JSON.parse(raw) as PositionFix[]) : [];
    const since = Date.now() - MAX_AGE_MS;
    return Array.isArray(list) ? list.filter((f) => f && typeof f.at === 'string' && Date.parse(f.at) >= since) : [];
  } catch {
    return [];
  }
}

/** Every second one of the older half goes: the day keeps its shape, at less detail. */
const thin = (list: PositionFix[]): PositionFix[] => {
  const half = Math.floor(list.length / 2);
  return [...list.slice(0, half).filter((_, i) => i % 2 === 0), ...list.slice(half)];
};

/** Written as it is if it fits; thinned until it does (storage full); false only if nothing could be written. */
function write(driverId: string, list: PositionFix[]): boolean {
  let l = list;
  while (l.length > MAX) l = thin(l);
  for (;;) {
    try {
      if (l.length) localStorage.setItem(keyFor(driverId), JSON.stringify(l));
      else localStorage.removeItem(keyFor(driverId));
      return true;
    } catch {
      if (l.length < 20) return false;
      l = thin(l);
    }
  }
}

const metres = (a: PositionFix, b: PositionFix) => {
  const r = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(x));
};

export const keptFixes = (driverId: string | null | undefined): number => (driverId ? read(driverId).length : 0);

export function keepFix(driverId: string, fix: PositionFix): number {
  const list = read(driverId);
  const last = list[list.length - 1];
  if (last && !list.some((f) => f.fixId === fix.fixId)) {
    const gap = Date.parse(fix.at) - Date.parse(last.at);
    const moved = metres(last, fix);
    /* Parked: the same place again within five minutes adds nothing. Moving: every 15 s or 250 m. */
    if (moved < PARKED_M ? gap < PARKED_EVERY_MS : gap < KEEP_EVERY_MS && moved < KEEP_AFTER_M) return list.length;
  }
  if (!list.some((f) => f.fixId === fix.fixId)) list.push(fix);
  write(driverId, list);
  /* What the phone really holds (Stage C H1: never a count it could not keep). */
  return read(driverId).length;
}

/** A fix's own id: random, so two phones (or two fixes in one millisecond) never share one. */
export function newFixId(): string {
  try { if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID(); } catch { /* below */ }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

let sending: Promise<number> | null = null;
/**
 * Send what is kept, oldest first, a batch at a time. What the server took (written, or already had) leaves the
 * phone; a batch that fails stays, and the rest wait for the next try. Returns how many are still kept.
 */
export function sendKeptFixes(driverId: string | null | undefined): Promise<number> {
  if (!driverId) return Promise.resolve(0);
  if (sending) return sending;
  sending = (async () => {
    try {
      for (;;) {
        const list = read(driverId);
        if (!list.length) { write(driverId, []); return 0; }
        const batch = list.slice(0, BATCH);
        try {
          await sendPositions(batch);
        } catch (e) {
          /* Stage C (M1): only the server's own "this batch can never be taken" drops them; anything else (no signal,
             the server busy, a database refusal) keeps them for the next try. */
          if ((e as { code?: string })?.code === 'bad_batch') {
            const gone = new Set(batch.map((f) => f.fixId));
            write(driverId, read(driverId).filter((f) => !gone.has(f.fixId)));
            continue;
          }
          return read(driverId).length;
        }
        const sent = new Set(batch.map((f) => f.fixId));
        write(driverId, read(driverId).filter((f) => !sent.has(f.fixId)));
      }
    } finally {
      sending = null;
    }
  })();
  return sending;
}
