import { DEFAULT_ACCESS_WINDOW, type AccessWindow } from '@puriflow/shared';

/**
 * The server's access window. Configurable because the office may want to
 * move the hours without a deploy — but it is announced at boot, loudly,
 * whenever it is not the standard one. A security control that can be
 * widened by an environment variable is only safe if nobody can widen it
 * quietly.
 */
function num(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

export const accessWindow: AccessWindow = {
  openHour: num(process.env.ACCESS_OPEN_HOUR, DEFAULT_ACCESS_WINDOW.openHour),
  closeHour: num(process.env.ACCESS_CLOSE_HOUR, DEFAULT_ACCESS_WINDOW.closeHour),
  tzOffsetHours: num(process.env.ACCESS_TZ_OFFSET_HOURS, DEFAULT_ACCESS_WINDOW.tzOffsetHours)
};

export function announceAccessWindow(): void {
  const std =
    accessWindow.openHour === DEFAULT_ACCESS_WINDOW.openHour &&
    accessWindow.closeHour === DEFAULT_ACCESS_WINDOW.closeHour;
  const line = `[access-window] drivers and technicians: ${accessWindow.openHour}:00–${accessWindow.closeHour}:00 (UTC+${accessWindow.tzOffsetHours}); management exempt`;
  if (std) console.log(line);
  else console.warn(`${line} — NON-STANDARD, the shipped rule is ${DEFAULT_ACCESS_WINDOW.openHour}:00–${DEFAULT_ACCESS_WINDOW.closeHour}:00`);
}
