import { useNavigate } from 'react-router-dom';
import { useHeader } from '../state/chromeStore';
import { useAuthStore } from '../state/authStore';
import { useLabel } from '../state/contentLabelsStore';

/* ── How the app works, section by section ──────────────────────────
   Asked for by the office on 27 September, with the duty flow — the
   count on the way out, the count and the day on the way back — spelt
   out, because that is the part that is new to everyone. Plain words,
   nothing to configure. */

interface Step { title: string; lines: string[] }

const DRIVER: Step[] = [
  {
    title: 'Home',
    lines: [
      'The day at a glance: whether you are on duty, the monthly round\'s progress, and the sections below.',
      'Anything the phone could not send (no signal) waits under "Waiting to send" and goes when signal returns. Nothing you signed is lost.',
      '"Sent to the office today" is your own record: the load you counted, what came back, and the day\'s summary, with the time each went.'
    ]
  },
  {
    title: 'Going on duty — every morning',
    lines: [
      'Press Go on duty. Allow location when the phone asks: the office sees where the van is while the app is open.',
      'A card then asks what you loaded: the branch the van was loaded at, and the full bottles per container and water. Press Save the count.',
      'The office\'s bottle stock moves on this count, so it matters. If you cannot count right now, press "Not now — remind me": the reminder stays on Home until the count is done.'
    ]
  },
  {
    title: 'The run sheet and the orders',
    lines: [
      'Rentals run sheet: the month\'s exchanges, grouped by area in driving order. Refill & exchange, Branded water and Product orders each have their own list.',
      'Open a stop to see the customer, the address, the delivery notes and the bottle balance before you arrive.',
      'A new job for you arrives as a notification when notifications are on (Turn on in the bar at the top, or Account).'
    ]
  },
  {
    title: 'Fulfilling an order',
    lines: [
      'Enter what you delivered, the bottles delivered and the empties collected. The bottle balance updates as you type.',
      'If the office marked the exchange for the free dispenser service, say whether you did it.',
      'Money taken at the door: enter the amount, choose Cash, Card or EFT and add the receipt or reference. Leave it empty on an invoiced account.',
      'A delivery photo is optional. Then Continue to signatures: the customer signs, you sign, and the delivery is recorded. It cannot be changed afterwards.'
    ]
  },
  {
    title: 'Going off duty — every evening',
    lines: [
      'Press Go off duty. Location sharing stops at once.',
      'A card asks what came back to the store: full bottles and empties per container. An empty van is a count of 0 — type it. The day cannot be sent without this count.',
      'Press Send the count and the day. The office receives the count and your day\'s summary: stops signed for, bottles out and back, cash and card taken. The same summary shows on your phone.'
    ]
  },
  {
    title: 'Notifications and location',
    lines: [
      'Turn on notifications once: Turn on in the bar at the top, or Account. On an iPhone, first add the app to the Home Screen (Share → Add to Home Screen) and open it from there.',
      'Location is shared only while you are on duty and the app is open. With the screen locked, the office sees your last position and how old it is.'
    ]
  }
];

const TECHNICIAN: Step[] = [
  {
    title: 'Home',
    lines: ['Your jobs for the day: filter services and installations, each in its own list. A job assigned to you by name shows for you alone.']
  },
  {
    title: 'A job card',
    lines: [
      'Check in when you arrive; the time is recorded. Tick each part as you fit it — the office\'s filter status moves on your ticks.',
      'Add the materials used and any notes. Check out when you leave.',
      'The customer signs, you sign, and the job card is closed and locked. The office receives it at once.'
    ]
  },
  {
    title: 'Notifications',
    lines: ['Turn them on once from Home so a new job reaches you with the app closed. On an iPhone, add the app to the Home Screen first.']
  }
];

export function HowItWorksScreen() {
  const navigate = useNavigate();
  const role = useAuthStore((s) => s.driver?.role);
  const appLabel = useLabel('app');
  useHeader(appLabel, 'How it works');
  const steps = role === 'technician' ? TECHNICIAN : DRIVER;
  return (
    <div className="screen">
      {steps.map((s) => (
        <div key={s.title} className="card stack--sm" data-testid="how-step">
          <div className="kicker">{s.title}</div>
          {s.lines.map((l, i) => (
            <div key={i} style={{ font: '400 14px/1.5 Inter', color: 'var(--pf-ink-2)', paddingLeft: 12, borderLeft: '2px solid var(--pf-border-strong)' }}>{l}</div>
          ))}
        </div>
      ))}
      <button className="btn-outline-action btn" onClick={() => navigate(-1)}>Back</button>
    </div>
  );
}
