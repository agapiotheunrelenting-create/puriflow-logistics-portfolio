/**
 * v136 — WHAT A FILL-UP SAYS, AND HOW FAR THE VAN WENT (the owner, 18 October: "calculate the cost per litre, then
 * cost per kilometre … give senior management the metric data … fuel consumption on the road. And better ways to
 * optimise that").
 *
 *   fillFigures   one fill-up against the same van's fill before it: the price of a litre (from the slip), the
 *                 kilometres since (the odometer), and so kilometres a litre and rands a kilometre. Full to full:
 *                 the fuel put in now is what the kilometres since the last fill used. A stretch of 2,000 km or more,
 *                 or none, gives no consumption (a slip is missing, or a digit was added).
 *   cleanedKm     the kilometres a phone's positions say were driven on duty, cleaned first: a fix the phone itself
 *                 marks as poor (over 50 m) is left out; a step shorter than the fixes' own uncertainty (at least
 *                 20 m) is the van standing still, not moving; a step faster than 160 km/h is a jump, not driving.
 *                 Only the total is kept, never the positions (POPIA: the positions go after 30 days).
 */
import { FUEL_KM_JUMP } from './fuelChecks.js';

export interface FillFigures { perLitre: number; km: number | null; kmPerLitre: number | null; randPerKm: number | null }
const r2 = (n: number) => Math.round(n * 100) / 100;

export function fillFigures(fill: { litres: number; amount: number; odometer: number }, previousOdometer: number | null | undefined,
  kmJump: number = FUEL_KM_JUMP): FillFigures {
  const perLitre = r2(fill.amount / fill.litres);
  const km = previousOdometer === null || previousOdometer === undefined ? null : fill.odometer - previousOdometer;
  /* Ops release 3 (R3-h): the distance is the one Ops sets, passed in; 2,000 km when the office cannot be read. */
  if (km === null || km <= 0 || km >= kmJump) return { perLitre, km: km !== null && km > 0 ? km : null, kmPerLitre: null, randPerKm: null };
  return { perLitre, km, kmPerLitre: r2(km / fill.litres), randPerKm: r2(fill.amount / km) };
}

export interface Fix { lat: number; lng: number; accuracyM: number | null; at: number }
export const KM_MAX_ACCURACY_M = 50;
export const KM_MIN_STEP_M = 20;
export const KM_MAX_SPEED_MS = 160 / 3.6;

/** Metres between two points on the earth (haversine). */
export function metresBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6_371_000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Kilometres driven, from the fixes in the order they were taken. */
export function cleanedKm(fixes: Fix[]): { km: number; used: number } {
  let anchor: Fix | null = null;
  let metres = 0;
  let used = 0;
  for (const f of fixes) {
    if (f.accuracyM !== null && f.accuracyM > KM_MAX_ACCURACY_M) continue;
    if (!anchor) { anchor = f; used += 1; continue; }
    const d = metresBetween(anchor, f);
    const noise = Math.max(KM_MIN_STEP_M, ((anchor.accuracyM ?? 0) + (f.accuracyM ?? 0)) / 2);
    if (d < noise) continue;
    const secs = (f.at - anchor.at) / 1000;
    if (secs <= 0 || d / secs > KM_MAX_SPEED_MS) continue;
    metres += d;
    anchor = f;
    used += 1;
  }
  return { km: Math.round(metres / 10) / 100, used };
}
