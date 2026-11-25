import type { AuthDriver } from './authStore';

/**
 * The sign-in greeting on the home screen.
 *
 * One short line, picked at random when someone signs in and kept for
 * that session. The time of day is South Africa's, whatever the phone's
 * clock is set to. Drivers and technicians are greeted by first name;
 * the office's shared login (management) gets a general line. The line
 * shown last time on this phone never comes straight back. The same
 * lines as Puriflow Ops, so the two apps sound like one business.
 */
const NAMED: Record<Slot, string[]> = {
  morning: [
    'Good morning, {name}.', 'Ready for a productive day, {name}?', 'Morning, {name}! Coffee first?',
    "Rise and shine, {name}. Let's go.", 'Fresh day, fresh start, {name}.', 'Morning, {name}. The road awaits.',
    'Top of the morning, {name}!', 'Morning, {name}. Drive safe today.'
  ],
  afternoon: [
    'Good afternoon, {name}.', 'Afternoon, {name}. Keep it flowing.', 'Halfway there, {name}. Keep going!',
    'Good afternoon, {name}. Nearly there.', 'Afternoon, {name}. Stay hydrated!', 'Keep the momentum going, {name}!'
  ],
  evening: [
    'Good evening, {name}.', 'Evening, {name}. Wrapping up?', 'Good evening, {name}. Great work today.',
    'Evening, {name}. Home time soon.'
  ],
  night: ['Working late, {name}?', 'Still up, {name}? Rest well.', 'Late one tonight, {name}?']
};
const TEAM: Record<Slot, string[]> = {
  morning: ['Good morning, office team!', 'Morning, office team. Ready to roll?', 'Rise and shine, office team!'],
  afternoon: ['Good afternoon, office team!', 'Afternoon, office team. Keep it flowing.'],
  evening: ['Good evening, office team!', 'Evening, office team. Wrapping up?'],
  night: ['Working late, office team?', 'Burning the midnight oil, office team?']
};

type Slot = 'morning' | 'afternoon' | 'evening' | 'night';

export function southAfricanHour(now = new Date()): number {
  try {
    return (
      Number(
        new Intl.DateTimeFormat('en-ZA', { timeZone: 'Africa/Johannesburg', hour: '2-digit', hourCycle: 'h23' })
          .format(now)
          .replace(/\D/g, '')
      ) % 24
    );
  } catch {
    return now.getHours();
  }
}

export function timeOfDay(hour: number): Slot {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 22) return 'evening';
  return 'night';
}

export function pickGreeting(
  driver: Pick<AuthDriver, 'name' | 'role'> | null,
  { now = new Date(), last = '', rand = Math.random }: { now?: Date; last?: string; rand?: () => number } = {}
): string {
  const first = String(driver?.name ?? '').trim().split(/\s+/)[0] ?? '';
  const named = driver && driver.role !== 'management' && first;
  const pool = (named ? NAMED : TEAM)[timeOfDay(southAfricanHour(now))];
  const fill = (t: string) => t.replace('{name}', first);
  const options = pool.map(fill).filter((g) => g !== last);
  return options[Math.floor(rand() * options.length)] ?? fill(pool[0]);
}

const LAST = 'pf-last-greeting';
/** Picked at sign-in; remembers the line so the next sign-in picks another. */
export function greetingForSignIn(driver: Pick<AuthDriver, 'name' | 'role'>): string {
  let last = '';
  try {
    last = localStorage.getItem(LAST) ?? '';
  } catch {
    /* private window: any line will do */
  }
  const g = pickGreeting(driver, { last });
  try {
    localStorage.setItem(LAST, g);
  } catch {
    /* as above */
  }
  return g;
}
