/**
 * v115: FUEL SLIP CHECKS — the owner, 9 October ("Build 1": warn when a
 * fill-up's odometer is lower than that van's last reading, or its cost per
 * km is far off the van's average).
 *
 * A fill-up is read against the same van's earlier fill-ups, in the order
 * they were filled:
 *   - the odometer lower than the last reading: a typing slip, or the wrong van;
 *   - 2,000 km or more since the last fill-up: a slip is missing, or a digit
 *     was added to the odometer (a van's tank lasts well under that);
 *   - the cost of each kilometre since the last fill-up more than 1.5 times the
 *     van's usual, or under two-thirds of it, once the van has three earlier
 *     stretches to make a usual from: the litres, the rands or the odometer are
 *     wrong, or (when low) a fill-up in between was not recorded.
 * Nothing is refused here: the office sees the reason beside the slip.
 * Puriflow Ops holds the same rules (api/src/services/fuelChecks.ts).
 * Ops release 3 (R3-h): the distance is the one Ops sets (Ops → Fleet, its
 * warnings record), passed in as kmJump; 2,000 km when the office cannot be read.
 */
import { countText, randText } from './money.js';
export interface FuelFill { id?: string; spentOn: string; createdAt?: string | null; odometer: number | null; amount: number }
export type FuelCheckCode = 'odometer_back' | 'km_jump' | 'cost_per_km';
export interface FuelCheck { code: FuelCheckCode; text: string }

export const FUEL_KM_JUMP = 2000;
export const FUEL_RATIO = 1.5;
export const FUEL_MIN_STRETCHES = 3;

const km = (n: number) => `${countText(n)} km`;
const rand = (n: number) => randText(n);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayWords = (iso: string) => { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return `${d} ${MONTHS[(m ?? 1) - 1]} ${y}`; };
const order = (a: FuelFill, b: FuelFill) => String(a.spentOn).localeCompare(String(b.spentOn))
  || String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? ''));

/** The van's usual cost of a kilometre: the rands of every fill after the first
 *  over the kilometres between the first and last reading (full to full), when
 *  there are enough stretches to call it usual; else null. */
export function usualPerKm(fills: FuelFill[], kmJump: number = FUEL_KM_JUMP): number | null {
  const read = fills.filter((f) => f.odometer !== null && f.odometer !== undefined).slice().sort(order);
  let rands = 0, dist = 0, stretches = 0;
  for (let i = 1; i < read.length; i += 1) {
    const d = Number(read[i]!.odometer) - Number(read[i - 1]!.odometer);
    if (d <= 0 || d >= kmJump) continue; // a doubtful stretch never sets the usual
    rands += Number(read[i]!.amount); dist += d; stretches += 1;
  }
  return stretches >= FUEL_MIN_STRETCHES && dist > 0 ? rands / dist : null;
}

/** What is doubtful about one fill-up, against the same van's earlier ones. */
export function fuelChecks(fill: FuelFill, earlier: FuelFill[], kmJump: number = FUEL_KM_JUMP): FuelCheck[] {
  if (fill.odometer === null || fill.odometer === undefined) return [];
  /* Only the fill-ups before this one count: the whole history may be passed. */
  const before = earlier.filter((f) => f !== fill && (f.id === undefined || f.id !== fill.id) && order(f, fill) < 0
    && f.odometer !== null && f.odometer !== undefined).slice().sort(order);
  const last = before[before.length - 1];
  if (!last) return [];
  const odo = Number(fill.odometer), lastOdo = Number(last.odometer);
  const on = dayWords(String(last.spentOn));
  if (odo < lastOdo) {
    return [{ code: 'odometer_back', text: `The odometer, ${km(odo)}, is lower than this van's last reading, ${km(lastOdo)} on ${on}.` }];
  }
  const dist = odo - lastOdo;
  if (dist === 0) return [];
  if (dist >= kmJump) {
    return [{ code: 'km_jump', text: `${km(dist)} since the last fill-up on ${on}: a slip may be missing, or check the odometer.` }];
  }
  const usual = usualPerKm(before, kmJump);
  const now = Number(fill.amount) / dist;
  if (usual !== null && (now > usual * FUEL_RATIO || now < usual / FUEL_RATIO)) {
    return [{ code: 'cost_per_km', text: now > usual
      ? `${rand(now)} a km since the last fill-up, against this van's usual ${rand(usual)}: check the litres, the rands and the odometer.`
      : `${rand(now)} a km since the last fill-up, against this van's usual ${rand(usual)}: a fill-up in between may not have been recorded.` }];
  }
  return [];
}
