/* ── Clara's lines said live (v114) ─────────────────────────────────
   The office recorded Clara explaining the Driver App in October (v106).
   What has changed since — the goods counts on Fulfil order (v111) and the
   fuel slips (v114) — is said in her own voice live: the Driver App's
   server asks Puriflow Ops, over the signed link, to say these words once,
   and both keep the audio, so every phone after the first costs nothing.
   The web app shows the same words as captions. When the office records
   one of these itself, its file replaces the live line. */
export interface ClaraLiveLine { key: string; role: 'driver' | 'technician' | 'management' | 'coordinator'; title: string; text: string }

const FUEL = "Fuel consumption is where every fill-up goes. Press Record a fill-up on Home, or Fuel consumption in the menu under your initials. Choose the van and the branch, then type the litres, the amount in rands, and the odometer reading, and take a photo of the slip; the garage is optional. Press Save the fill-up. If the phone questions the slip, because it is two thousand kilometres or more since the last fill-up, or a kilometre costs far more or less than this van's usual, check the litres, the rands and the odometer; if they are right, press Save anyway. It goes straight to the office's Expenses for that branch, with the van, the litres and the slip, and My fill-ups shows it at the office with its reference. No signal? It waits on the phone and sends itself when there is one. Keep the paper slip for the office.";

export const WELCOME_LAST = 'Select Show me around for a quick guided tour, or Go straight in. Whenever you need me, press Help at the top.';
/** One role's welcome: its scenes, then the way in. Keys run 1, 2, 3… with the last scene's line the same for every role. */
function welcomeLines(role: ClaraLiveLine['role'], prefix: string, lines: string[]): ClaraLiveLine[] {
  return [...lines, WELCOME_LAST].map((text, i) => ({ key: `${prefix}${prefix.endsWith('-m') ? '' : '-'}${i + 1}`, role, title: `The welcome, ${i + 1}`, text }));
}

export const CLARA_LIVE_LINES: ClaraLiveLine[] = [
  { key: 'drv-fulfil', role: 'driver', title: 'Fulfil the order',
    text: "Fulfil order is where you record what really happened. The monthly bottle quota at the top is set by management, so it can't be changed here. If Dispenser service is due, service the dispenser, then press Serviced, or press Not done and say why in the notes; the office keeps it due for next month. Next is Bottle movement, the heart of it. Bottles delivered starts at what the office asked for. Use plus and minus to match what you actually handed over. Do the same for Empties collected. If the office asked for nothing back, it says Nothing to collect; if the customer hands you empties anyway, press They handed back empties and count them. As you count, the closing balance works itself out and tells you plainly who owes whom. Goods on the order, like packs of water, branded bottles or products, each have their own count, starting at what was ordered. If fewer were handed over, lower it; it can't go above the order. The app marks the line short, the customer signs for what they actually got, and the office is told, so it can send the rest or settle it. Always count what's real. Under Delivery notes, leave a note for the office if anything was unusual, and add a photo if it helps. If the customer paid you, type the amount under Money taken at the door, choose cash, card or EFT, and add the receipt or reference. Most accounts are invoiced monthly, so usually you leave it empty. Then press Continue to signatures." },
  { key: 'drv-fuel', role: 'driver', title: 'Fuel: recording a fill-up', text: FUEL },
  { key: 'tech-fuel', role: 'technician', title: 'Fuel: recording a fill-up', text: FUEL },
  /* v136 (the owner, 18 October: "as we did for Puriflow Ops create a welcome section for the drivers app"): the
     welcome's scenes, one line each, said in her voice the first time and kept. The last is the same for everyone. */
  ...welcomeLines('driver', 'drv-welcome', [
    "Hi, I'm Clara! Welcome to the Puriflow Driver App: your day's deliveries, your customers and a signed record of every drop, on one phone.",
    'Go on duty, count the bottles on the van, and the office sees where the van is while you work.',
    'At each stop, count what you hand over and collect, and you both sign. It goes straight back to Puriflow Ops.',
    'No signal? Keep working: your stops stay on the phone and send themselves when the signal is back.',
    'Record every fill-up with a photo of the slip, and go off duty at the store to send the day.'
  ]),
  ...welcomeLines('technician', 'tech-welcome', [
    "Hi, I'm Clara! Welcome to the Puriflow Driver App, where your job cards for installations and filter services arrive from the office.",
    "Each job card shows the customer, their system and what is due.",
    'Record the parts and the hours, and the customer signs. The job card goes straight back to Puriflow Ops.',
    'No signal on site? The job card keeps working and sends itself later.'
  ]),
  ...welcomeLines('management', 'drv-welcome-m', [
    "Hi, I'm Clara! Welcome to the Driver App's management screens: the field team's work, where the vans are, and the team's logins.",
    'Tracking shows each van on duty. Team logins adds, renames and resets the team, confirmed with your passkey.'
  ]),
  ...welcomeLines('coordinator', 'wh-welcome', [
    "Hi, I'm Clara! Welcome to the Puriflow Driver App, where you count the warehouse stock for the office."
  ]),
];

/** A short, stable fingerprint of a line's words, so a phone fetches a changed line afresh. */
export function claraLineHash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i += 1) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}
