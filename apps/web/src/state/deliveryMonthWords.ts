import { deliveryMonth } from '@puriflow/shared';

/** The delivery month in the words the lists use: "October", "25 Sept", "25 Sept – 24 Oct". */
export function deliveryMonthWords(now = new Date()) {
  const m = deliveryMonth(now);
  const day = (d: Date) => d.toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', timeZone: 'Africa/Johannesburg' });
  const lastDay = new Date(m.end.getTime() - 60_000);
  return {
    month: new Date(`${m.key}-15T12:00:00Z`).toLocaleDateString('en-ZA', { month: 'long', timeZone: 'Africa/Johannesburg' }),
    since: day(m.start),
    range: `${day(m.start)} – ${day(lastDay)}`
  };
}
