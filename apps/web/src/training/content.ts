/* ══════════════════════════════════════════════════════════════════
   TUTORIALS & TRAINING ON THE PHONE (v97)

   The office, 1 October: "Create the same tutorial section for drivers
   app" — the guide Puriflow Ops has had since v95, with the droplet in
   the office's new pictures (the cap is the driver's, the goggles the
   technician's). A welcome at the first sign-in that can be skipped; a
   short tour over the real screens; a tutorial per part of the day,
   taught the way the office thinks (what is this, when, what first, what
   next, what to watch out for); a knowledge check at the end of each;
   Help me offering the topics of the screen you are on; a search;
   progress kept per person.

   Content first, then the little code that shows it. A step that points
   at a control names it the way the tests protect it (a data-testid, the
   menu's data-nav), so a step cannot quietly point at nothing:
   tests/driver-training-logic.mjs checks every anchor against the app.
   ══════════════════════════════════════════════════════════════════ */
import type { Role } from '@puriflow/shared';

/* The droplet's moods: decoration, so a screen reader skips them. */
export const GUIDE_LOOKS = ['welcome', 'hello', 'pointing', 'thinking', 'correct', 'not-quite', 'tip', 'support', 'support-float', 'cool',
  'keep-going', 'reminder', 'awesome', 'hero', 'not-sure', 'safety', 'making-progress'] as const;
export type GuideLook = (typeof GUIDE_LOOKS)[number];
/* v98: the droplet's poses are cut out (no ground of their own), except
   these three, which show where the driver is: on the road beside the
   van, and buckled in. The office, 1 October: "when the mascot is in an
   office background or in a truck, don't remove the background." */
export const GUIDE_GROUNDED: readonly string[] = ['keep-going', 'making-progress', 'safety'];
/** Shown on its own picture (a scene, or a pose with its place round it), rather than cut out. */
export const guideHasGround = (name: string) => !!GUIDE_SCENES[name] || GUIDE_GROUNDED.includes(name);

/* The scenes: they carry part of the lesson, so each says what it shows.
   No cardboard boxes on the phone: the office, 1 October, "boxes are for
   the warehouse / inventory section of Puriflow Ops". The pictures with
   boxes went there; the drivers' pictures show bottles. */
export const GUIDE_SCENES: Record<string, string> = {
  'scene-briefing': 'The droplet in the van checking the day on the phone',
  'scene-route': 'The droplet pointing out the route on a map',
  'scene-route-phone': 'The droplet beside the van with directions on the phone',
  'scene-on-track': 'The droplet back on track: the route on the map and a green tick on the phone',
  'scene-location': 'The droplet at the van finding the customer on the phone',
  'scene-load-van': 'The droplet loading 20-litre bottles into the van',
  'scene-lift': 'The droplet lifting a 20-litre bottle close to the body, legs bent',
  'scene-door': 'The droplet carrying a bottle to the customer’s door',
  'scene-handover': 'The droplet handing over a 20-litre bottle with the order confirmed',
  'scene-new-order': 'The droplet surprised by a new order on the phone',
  'scene-open-order': 'The droplet opening an order’s details on the phone',
  'scene-delivered-qty': 'The droplet entering the bottles delivered',
  'scene-collected-qty': 'The droplet entering the empties collected',
  'scene-review': 'The droplet checking the order with a magnifying glass before signing',
  'scene-checklist': 'The droplet with thumbs up beside a ticked checklist on the phone',
  'scene-submit': 'The droplet pressing to send the finished order',
  'scene-complete': 'The droplet celebrating a completed delivery beside the van',
  'scene-van-done': 'The droplet at the van, phone in hand, all done',
  'scene-missing': 'The droplet puzzled by something missing on the phone',
  'scene-alert': 'The droplet noticing a warning about the van',
  'scene-app-check': 'The droplet checking the app beside the van',
  'scene-key-tasks': 'The droplet beside the key tasks: check the route, confirm deliveries, update the app, ask for help',
  'scene-my-deliveries': 'The droplet showing the app’s sections on the phone',
  'scene-help': 'The droplet sitting beside a help sign',
  'scene-champion': 'The droplet in sunglasses with every stop ticked',
  'scene-trained': 'The droplet celebrating with training finished on the phone',
  'scene-tech-site': 'The droplet looking up which systems are on site',
  'scene-tech-order': 'The technician droplet with a clipboard and the service order',
  'scene-tech-select': 'The droplet in safety goggles choosing the system to service',
  'scene-tech-filters': 'The droplet checking the filters’ status',
  'scene-tech-record': 'The technician droplet with the service checklist and a new filter',
  'scene-tech-done': 'The droplet beside the job card: service completed'
};

export const guideSrc = (name: string) =>
  `/guide/${(GUIDE_LOOKS as readonly string[]).includes(name) || GUIDE_SCENES[name] ? name : 'hello'}.webp?v=136`;

/* ── The tutorials ──────────────────────────────────────────────────
   `roles`: who takes it (the tour walks their own screens). `readers`:
   who may read it as well — Management reads what the team is taught,
   on cards, without being sent to screens it does not have. `where`:
   the screen a step belongs to (a path, or the start of one for a
   record such as /customer/…); `anchor`: the control it lights up. */
export interface TrainingStep {
  id: string;
  title: string;
  body: string;
  tip?: string;
  scene?: string;
  where?: { path?: string; prefix?: string };
  anchor?: string;
  keywords?: string[];
}
export interface QuizQuestion { q: string; options: string[]; answer: number; why: string }
export interface Tutorial {
  id: string;
  group: 'start' | 'day' | 'deliver' | 'technician' | 'management' | 'everyone';
  roles: Role[];
  readers?: Role[];
  minutes: number;
  look: GuideLook;
  scene: string;
  title: string;
  blurb: string;
  steps: TrainingStep[];
  quiz: QuizQuestion[];
}

export const TRAINING: Tutorial[] = [
  /* ── Drivers ─────────────────────────────────────────────────────── */
  {
    id: 'start', group: 'start', roles: ['driver'], readers: ['management'], minutes: 3, look: 'welcome', scene: 'scene-key-tasks',
    title: 'Let’s get started',
    blurb: 'Home, your lists, a delivery from start to finish, and where this guide lives.',
    steps: [
      { id: 'home', title: 'Home is your day', where: { path: '/dashboard' }, anchor: 'nav:/dashboard', scene: 'scene-briefing',
        body: 'Home shows whether you are on duty, how far the month’s rental round has got, what you have sent to the office today, and the sections below. Start every day here.',
        keywords: ['home', 'dashboard', 'today'] },
      { id: 'duty', title: 'Go on duty before you drive off', where: { path: '/dashboard' }, anchor: 'testid:duty-toggle', scene: 'scene-route-phone',
        body: 'Go on duty starts your shift: the office can see where the van is while the app is open. Go off duty at the end of the day sends the day to the office.',
        keywords: ['duty', 'shift', 'start'] },
      { id: 'lists', title: 'Your lists, at the foot of the screen', where: { path: '/dashboard' }, anchor: 'css:.bottom-nav', scene: 'scene-my-deliveries',
        body: 'Rentals is the month’s run sheet. Refills, Branded and Products are the other orders the office has sent you. Each shows how many are waiting. Every list opens on To do now — today’s work and anything from earlier still to finish; Coming up holds orders sent early for a later day; Done shows what you finished today, this week or this month.',
        keywords: ['menu', 'run sheet', 'refills', 'branded', 'products', 'to do now', 'coming up', 'done', 'tabs'] },
      { id: 'stop', title: 'A delivery: open, deliver, sign', where: { prefix: '/customer/' }, scene: 'scene-handover',
        body: 'Open a stop to see the customer, the address and what to deliver. Press Fulfil this order, enter the bottles delivered and collected, then the customer signs and you sign. The office has it within seconds.' },
      { id: 'cant', title: 'Couldn’t deliver? Say why', where: { prefix: '/customer/' }, scene: 'scene-missing',
        body: 'If nobody answers the gate, nobody is home or you are not let in, press Couldn’t deliver on the stop and pick the reason. The office is told at once and sets a new day.' },
      { id: 'signal', title: 'No signal? Nothing is lost', where: { path: '/dashboard' }, scene: 'scene-van-done',
        body: 'A signed delivery with no signal waits on the phone under Waiting to send and goes by itself when the signal is back. Keep working.' },
      { id: 'chat', title: 'Team chat with the office', where: { path: '/dashboard' }, anchor: 'testid:chat-open', scene: 'scene-briefing',
        body: 'The speech bubble at the top is Team chat: the office, the other drivers and the technicians, in one conversation. Say you can’t work today, ask for an order to be moved, or check something about a customer — here, not on WhatsApp, so it stays with the orders. A number on the bubble is what is new.',
        keywords: ['chat', 'team chat', 'message', 'office', 'sick', 'unavailable'] },
      { id: 'help', title: 'Help is always here', where: { path: '/dashboard' }, anchor: 'testid:help-me', scene: 'scene-help',
        body: 'Help, at the top of every screen, opens a panel at the right with the topics of the screen you are on and a search. It closes only with its ×. Every tutorial and your progress are under Account → Tutorials & training.',
        keywords: ['help', 'tutorial', 'training'] }
    ],
    quiz: [
      { q: 'What should you press before you drive off in the morning?', options: ['Nothing — just drive', 'Go on duty', 'Log out and in again'], answer: 1,
        why: 'Go on duty starts your shift, and the office can see the van while the app is open.' },
      { q: 'You signed a delivery but there is no signal. What happens?', options: ['The delivery is lost', 'It waits on the phone and goes when the signal is back', 'You must do it again tomorrow'], answer: 1,
        why: 'It waits under Waiting to send and goes by itself. Nothing you signed is lost.' }
    ]
  },
  {
    id: 'day', group: 'day', roles: ['driver'], readers: ['management'], minutes: 4, look: 'pointing', scene: 'scene-briefing',
    title: 'Your day: on duty, the load, off duty',
    blurb: 'The morning count, the van’s bottles through the day, and sending the day to the office.',
    steps: [
      { id: 'on', title: 'Go on duty', where: { path: '/dashboard' }, anchor: 'testid:duty-toggle', scene: 'scene-briefing',
        body: 'Press Go on duty. When the phone asks, allow location: the office sees the van only while you are on duty and the app is open.',
        tip: 'Location stops the moment you go off duty.', keywords: ['duty', 'location', 'gps'] },
      { id: 'load', title: 'Count the load — and why', where: { path: '/dashboard' }, anchor: 'testid:load-reminder', scene: 'scene-load-van',
        body: 'Why: the branch keeps a book of Puriflow’s own bottles in its store. Your morning count takes the full bottles you load out of that book, and your evening count puts back what returns — full and empty — so the office knows what is in the store, on the van and with customers, and a missing bottle shows up the same day. What to count: Puriflow’s bottles going out for rental deliveries and exchanges, branded water and product orders that carry bottles. Choose the branch the van was loaded at, then each container and water, and press Save the count.',
        tip: 'Do not count a refill customer’s own bottles: they belong to the customer, not to the store, so they are never in the store’s book. A van going to a supplier carries no bottles: there is nothing to count.',
        keywords: ['load', 'count', 'bottles', 'stock', 'why', 'refill'] },
      { id: 'van', title: 'The van’s bottles today', where: { path: '/dashboard' }, anchor: 'testid:van-today', scene: 'scene-key-tasks',
        body: 'Loaded, delivered, empties collected and full still on the van, worked out from your count and your signed deliveries. Sent to the office today lists what the office has received from your phone.' },
      { id: 'off', title: 'Go off duty and count back', where: { path: '/dashboard' }, anchor: 'testid:duty-toggle', scene: 'scene-van-done',
        body: 'At the end of the day press Go off duty. Count what came back to the store, full and empty, and press Send the count and the day. If nothing was loaded, Nothing on the van — send the day is one tap.',
        tip: 'An empty van is a count of 0: type it. The day cannot be sent without the return count.', keywords: ['off duty', 'return', 'end of day', 'summary'] },
      { id: 'summary', title: 'The day’s summary', where: { path: '/dashboard' }, scene: 'scene-champion',
        body: 'The office receives your stops signed for, bottles out and back, and the cash and card taken. The same summary stays on your phone.' }
    ],
    quiz: [
      { q: 'Why does the load count matter?', options: ['It does not', 'The store’s bottle stock moves on it', 'It decides your route'], answer: 1,
        why: 'The office’s bottle stock moves on your counts, out in the morning and back in the evening.' },
      { q: 'A refill customer gives you their own bottles to refill. Do they go in the load count?', options: ['Yes, every bottle on the van', 'No — they are the customer’s, not the store’s', 'Only the empty ones'], answer: 1,
        why: 'The count is the store’s own bottles. A refill customer’s bottles belong to them, so they are never in the store’s book.' },
      { q: 'The van came back empty. What do you count?', options: ['Skip the count', 'Type 0 and send the day', 'Count yesterday’s bottles'], answer: 1,
        why: 'An empty van is a count of 0. The day cannot be sent without the return count.' },
      { q: 'When can the office see where the van is?', options: ['Always', 'Only while you are on duty with the app open', 'Never'], answer: 1,
        why: 'Location is shared only on duty with the app open, and stops when you go off duty.' }
    ]
  },
  {
    id: 'round', group: 'day', roles: ['driver'], readers: ['management'], minutes: 3, look: 'pointing', scene: 'scene-route',
    title: 'The run sheet and your lists',
    blurb: 'The month’s rental round in driving order, and the other orders sent to you.',
    steps: [
      { id: 'run', title: 'The rental run sheet', where: { path: '/run-sheet' }, anchor: 'nav:/run-sheet', scene: 'scene-route',
        body: 'Every rental exchange due this delivery month (the 25th to the 24th), grouped by area in driving order. A stop you sign for is ticked off here and in the office.',
        keywords: ['run sheet', 'rentals', 'round', 'area', 'exchange'] },
      { id: 'marks', title: 'Read the marks on a stop', where: { path: '/run-sheet' }, scene: 'scene-on-track',
        body: 'A stop can carry + 1 dispenser (a first delivery: load the dispenser with the bottles), Dispenser service (the free three-monthly service is due on this exchange), the customer’s bottle balance, or the reason it was not delivered while it is with the office.' },
      { id: 'others', title: 'Refills, Branded, Products', where: { path: '/refill' }, anchor: 'nav:/refill', scene: 'scene-new-order',
        body: 'Orders the office sent you by name: refill and exchange deliveries, branded water, and products such as cups or filters. Each list shows what is open and what you completed this delivery month.',
        keywords: ['refill', 'branded', 'products', 'orders'] },
      { id: 'push', title: 'Hear of a new order', where: { path: '/account' }, anchor: 'testid:push-card', scene: 'scene-alert',
        body: 'Turn on notifications once: Turn on in the bar at the top, or here in Account. A new order then reaches the phone even when the app is closed.',
        tip: 'On an iPhone, first add the app to the Home Screen (Share → Add to Home Screen) and open it from there.', keywords: ['notifications', 'push', 'iphone'] },
      { id: 'search', title: 'Find a customer', where: { path: '/dashboard' }, anchor: 'testid:home-search', scene: 'scene-location',
        body: 'Customer search on Home finds a customer by name, company or address and opens their stop.' }
    ],
    quiz: [
      { q: 'How is the rental run sheet ordered?', options: ['Alphabetically', 'By area, in driving order', 'By who pays most'], answer: 1,
        why: 'Stops are grouped by area in driving order.' },
      { q: 'A stop says Dispenser service. What does it mean?', options: ['The dispenser is broken', 'The free three-monthly service is due on this exchange', 'Collect the dispenser'], answer: 1,
        why: 'Every rental gets a free dispenser service every three months; you are asked on the phone whether you did it.' }
    ]
  },
  {
    id: 'deliver', group: 'deliver', roles: ['driver'], readers: ['management'], minutes: 5, look: 'pointing', scene: 'scene-handover',
    title: 'Delivering an order',
    blurb: 'At the stop: check, deliver, count the empties, take payment, sign.',
    steps: [
      { id: 'open', title: 'Open the stop', where: { prefix: '/customer/' }, scene: 'scene-open-order',
        body: 'The stop shows the customer, the address, the order’s lines and the bottle position on arrival. Navigate with Google Maps or Waze from the top of the screen.',
        keywords: ['stop', 'customer', 'navigate', 'maps', 'waze'] },
      { id: 'check', title: 'Read the delivery notes first', where: { prefix: '/customer/' }, scene: 'scene-location',
        body: 'Delivery notes are how to get in: the gate, the intercom, where to leave the bottles. Customer details are kept by the office; if something is wrong, tell the office rather than guessing.',
        keywords: ['notes', 'gate', 'access'] },
      { id: 'fulfil', title: 'Fulfil this order', where: { prefix: '/fulfil/' }, scene: 'scene-collected-qty',
        body: 'Enter what you delivered and the empties you collected. The bottle balance updates as you type, so you can see it is right before the customer signs. Goods on the order — packs of water, branded bottles, a product — each have their own count, starting at what was ordered: lower it if fewer were handed over (never above the order). The line is marked short, the customer signs for what they got, and the office settles the rest.',
        tip: 'Count what is real: the office bills from what you count.',
        keywords: ['fulfil', 'delivered', 'collected', 'bottles', 'balance', 'short', 'handed over', 'packs', 'goods'] },
      { id: 'first', title: 'A first delivery: drop off only', where: { prefix: '/fulfil/' }, scene: 'scene-delivered-qty',
        body: 'On a new customer’s first delivery there is nothing to collect: it says so. Drop off the bottles (and the dispenser, if the order lists one). These are the bottles their contract includes — placed with them, not owed — so the balance reads Balanced, not “owes”.' },
      { id: 'kinds', title: 'What the visit is called', where: { prefix: '/customer/' }, scene: 'scene-open-order',
        body: 'First delivery: a new rental’s first water (and dispenser). Monthly delivery: the month’s water with nothing to collect. Monthly exchange: full bottles in, empties out. Extra delivery / Extra exchange: beyond the month, charged by the office.',
        keywords: ['first delivery', 'monthly delivery', 'monthly exchange', 'extra delivery'] },
      /* v99 (the brief of 4 October, §12): quotas, and an order running late. */
      { id: 'quota', title: 'The monthly quota', where: { prefix: '/customer/' }, scene: 'scene-delivered-qty',
        body: 'Monthly quota on the stop is what the customer’s contract includes each month: 4.00 × 18.9L is four bottles. A monthly delivery or exchange brings that. More than the quota is an Extra delivery the office raises and charges; fewer is water Puriflow still owes them, and the office sees it. Enter what really went out and came back — never round it to the quota.',
        keywords: ['quota', 'monthly quota', 'entitlement', 'how many', 'extra'] },
      { id: 'late', title: 'Running late', where: { prefix: '/customer/' }, scene: 'scene-alert',
        body: 'An order still open after its day is reported to the office as delayed (“Order for … has been delayed”). It stays on your list until you complete it, or press Couldn’t deliver with the reason. Running behind? Say so in Team chat: the office can move a stop to another driver, and a moved stop leaves your phone.',
        keywords: ['late', 'delayed', 'running late', 'behind', 'overdue', 'sick'] },
      { id: 'service', title: 'The dispenser service', where: { prefix: '/fulfil/' }, scene: 'scene-checklist',
        body: 'If the office marked this exchange for the free dispenser service, say whether you did it. The answer goes onto the customer’s account in the office.' },
      { id: 'money', title: 'Money taken at the door', where: { prefix: '/fulfil/' }, scene: 'scene-submit',
        body: 'If the customer pays you: the amount, then Cash, Card or EFT, with the receipt number or the reference. Leave it empty on an account the office invoices.',
        tip: 'Never guess an amount; if unsure, leave it and tell the office.', keywords: ['cash', 'card', 'eft', 'payment', 'money'] },
      { id: 'photo', title: 'A photo, if it helps', where: { prefix: '/fulfil/' }, scene: 'scene-review',
        body: 'A delivery photo is optional and never stops you finishing. Then press Continue to signatures.' }
    ],
    quiz: [
      { q: 'Where do you find how to get in at the gate?', options: ['In the delivery notes on the stop', 'Phone the office every time', 'Nowhere'], answer: 0,
        why: 'Delivery notes on the stop hold the access details the office keeps for you.' },
      { q: 'It is a new customer’s first delivery. How many empties do you collect?', options: ['Four', 'None — it is drop off only', 'As many as they have'], answer: 1,
        why: 'A first delivery is drop off only; the app says Nothing to collect.' },
      { q: 'The customer’s account is invoiced by the office. What do you put under Money taken?', options: ['The monthly amount', 'Leave it empty', 'R0 and a note'], answer: 1,
        why: 'Money taken at the door is only for money actually taken; invoiced accounts leave it empty.' },
      { q: 'A stop reads Monthly quota 4.00 × 18.9L. What does that mean?', options: ['Four 18.9L bottles a month are in their contract', 'They owe four bottles', 'Four deliveries a month'], answer: 0,
        why: 'The quota is the month’s water the contract includes — not a debt, and not a number of visits.' },
      { q: 'A stop is past its day and still open. What happens?', options: ['It disappears from your list', 'The office is told it is delayed; it stays on your list until you complete it or say Couldn’t deliver', 'It completes itself'], answer: 1,
        why: 'Nothing vanishes or closes by itself: the office is told, and you finish it or say why you could not.' }
    ]
  },
  {
    id: 'sign', group: 'deliver', roles: ['driver'], readers: ['management'], minutes: 3, look: 'pointing', scene: 'scene-complete',
    title: 'Signatures and the delivery note',
    blurb: 'Proof of delivery, the summary, and sending the note to the customer.',
    steps: [
      { id: 'customer', title: 'The customer signs', where: { prefix: '/sign/' }, scene: 'scene-handover',
        body: 'Type the name of the person signing, then hand them the phone to sign above the line with a finger. Undo takes back the last stroke; Clear starts again.',
        keywords: ['signature', 'sign', 'undo', 'clear'] },
      { id: 'driver', title: 'You sign, and it is done', where: { prefix: '/sign/' }, scene: 'scene-complete',
        body: 'Sign in your own box. The delivery is recorded and goes to the office; it cannot be changed afterwards.',
        tip: 'Check the bottles on the summary before you sign: a signed delivery is final.' },
      { id: 'summary', title: 'The summary', where: { prefix: '/summary/' }, scene: 'scene-van-done',
        body: 'Completed, with the bottles, the closing balance and both signatures. Queued for sync means it is waiting for signal and will go by itself.' },
      { id: 'note', title: 'The delivery note to the customer', where: { prefix: '/note/' }, scene: 'scene-submit',
        body: 'Open the delivery note to print it or send it to the customer’s email on file, or to another address they give you.',
        keywords: ['delivery note', 'email', 'print', 'pdf'] }
    ],
    quiz: [
      { q: 'Can a signed delivery be changed afterwards?', options: ['Yes, any time', 'No — check before you sign', 'Only on the same day'], answer: 1,
        why: 'A signed delivery is final; check the summary before signing.' },
      { q: 'The summary says Queued for sync. What do you do?', options: ['Do the delivery again', 'Nothing — it goes when there is signal', 'Phone the office at once'], answer: 1,
        why: 'Queued for sync is waiting for signal and goes by itself.' }
    ]
  },
  {
    id: 'not-delivered', group: 'deliver', roles: ['driver'], readers: ['management'], minutes: 2, look: 'not-sure', scene: 'scene-missing',
    title: 'When you can’t deliver',
    blurb: 'Nobody at the gate, nobody home, not let in: tell the office with one tap.',
    steps: [
      { id: 'try', title: 'Try first', where: { prefix: '/customer/' }, scene: 'scene-alert',
        body: 'Before you leave: phone the customer and give it a few minutes at the gate.' },
      { id: 'reason', title: 'Couldn’t deliver, and the reason', where: { prefix: '/customer/' }, scene: 'scene-missing',
        body: 'Press Couldn’t deliver and pick the reason: no answer at the gate or on the phone, nobody home, not let in, the customer asked for another day, could not get to the address, or other (say what happened).',
        keywords: ['not delivered', 'couldn’t deliver', 'reason', 'gate', 'nobody home'] },
      { id: 'office', title: 'The office takes it from there', where: { prefix: '/customer/' }, scene: 'scene-help',
        body: 'The order leaves your to-do and goes back to the office with your reason, and they set a new day. With no signal it waits on the phone and goes when there is.' },
      { id: 'after', title: 'Deliver after all', where: { prefix: '/customer/' }, scene: 'scene-on-track',
        body: 'The customer phones back and you turn round? Press Deliver after all on the stop and finish it as usual.' },
      { id: 'locked', title: 'Rescheduled — opens on its day', where: { prefix: '/customer/' }, scene: 'scene-open-order',
        body: 'An order the office moved to a later day shows greyed, under Coming up: “Rescheduled — opens Thu 9 Oct”. Until that day it cannot be fulfilled or marked not delivered — the phone and the server both refuse — so nothing is recorded as done before it happened. On its day it moves to To do now by itself; moved to today, it opens at once.',
        keywords: ['rescheduled', 'locked', 'opens', 'greyed', 'later day'] }
    ],
    quiz: [
      { q: 'Nobody answered the security gate. What do you do first?', options: ['Leave straight away', 'Phone the customer and wait a few minutes', 'Leave the bottles outside'], answer: 1,
        why: 'Phone the customer and give it a few minutes before you choose Couldn’t deliver.' },
      { q: 'You chose Couldn’t deliver, then the customer phoned. Can you still deliver?', options: ['No', 'Yes — Deliver after all', 'Only tomorrow'], answer: 1,
        why: 'Deliver after all reopens it and you finish it as usual.' },
      { q: 'A stop reads “Rescheduled — opens Thu 9 Oct”. It is Wednesday. Can you deliver it?', options: ['Yes, early is fine', 'No — it opens on Thursday', 'Only with a photo'], answer: 1,
        why: 'A rescheduled order is locked until its day, on the phone and on the server.' }
    ]
  },

  /* ── Everyone in the field ───────────────────────────────────────── */
  {
    id: 'safety', group: 'everyone', roles: ['driver', 'technician'], readers: ['management'], minutes: 2, look: 'safety', scene: 'scene-lift',
    title: 'Safe on the road, safe with the bottles',
    blurb: 'A 20-litre bottle weighs about 20 kg. Drive safe, lift safe.',
    steps: [
      { id: 'drive', title: 'Drive first, phone second', scene: 'scene-route-phone',
        body: 'Seatbelt on. Set the route before you pull off and do not use the app while driving: stop safely first. A late delivery is better than an accident.' },
      { id: 'lift', title: 'Lift with your legs', scene: 'scene-lift',
        body: 'Bend your knees, keep the bottle close to your body, and lift with your legs, not your back. Turn with your feet, not your waist.',
        tip: 'Never throw or drop a full bottle: it splits and the water is lost.' },
      { id: 'door', title: 'At the door', scene: 'scene-door',
        body: 'Put bottles down where the customer asks, never blocking a door or a passage. Check each seal is intact before you hand it over.' }
    ],
    quiz: [
      { q: 'How do you lift a full 20-litre bottle?', options: ['With your back, quickly', 'Knees bent, bottle close, lift with your legs', 'Throw it onto your shoulder'], answer: 1,
        why: 'Bend your knees, keep it close, lift with your legs.' },
      { q: 'You need the next address while driving. You…', options: ['Type it at the robot', 'Stop safely first', 'Ask the customer to phone'], answer: 1,
        why: 'Set the route before you pull off; stop safely to use the phone.' }
    ]
  },
  /* v114 (the owner, 8 October): every fill-up, with its slip, into the office's expenses. */
  {
    id: 'fuel', group: 'everyone', roles: ['driver', 'technician'], readers: ['management'], minutes: 2, look: 'pointing', scene: 'scene-submit',
    title: 'Fuel: record every fill-up',
    blurb: 'The litres, the rands, the odometer and a photo of the slip — straight into the office’s expenses.',
    steps: [
      { id: 'why', title: 'Why the office needs it', where: { path: '/fuel' }, anchor: 'testid:fuel-screen', scene: 'scene-review',
        body: 'Fuel is part of each branch’s monthly spending, and the office watches it against the branch’s cap. Your fill-up goes straight to Expenses in Puriflow Ops for that branch, with the van, the litres and the odometer — so the office sees the cost per litre and per kilometre for each van without typing a thing.',
        keywords: ['fuel', 'petrol', 'diesel', 'fill-up', 'slip', 'expenses'] },
      { id: 'record', title: 'Record a fill-up', where: { path: '/fuel' }, anchor: 'testid:fuel-van', scene: 'scene-submit',
        body: 'Press Record a fill-up on Home, or Fuel consumption in the menu under your initials. Choose the van and the branch, type the litres, the amount in rands and the odometer, take a photo of the slip, and press Save the fill-up.',
        tip: 'The photo of the slip is the proof: take it before you leave the garage.', keywords: ['record', 'odometer', 'litres', 'photo'] },
      /* v115 (the owner's "1", 9 October): the phone questions a slip that does not fit the van. */
      { id: 'check', title: 'When the phone questions a slip', where: { path: '/fuel' }, anchor: 'testid:fuel-odometer', scene: 'scene-submit',
        body: 'Before you save, the phone reads the slip against the van’s last fill-ups. An odometer lower than the last reading is refused. If it is 2,000 km or more since the last fill-up, or a kilometre costs far more or less than this van’s usual, an amber note says so and the button reads Save anyway. Check the litres, the rands and the odometer on the slip. If they are right, save it: the office sees the note beside it.',
        tip: 'A missing slip makes the next one look cheap per kilometre: record every fill-up, every time.', keywords: ['check', 'save anyway', 'odometer', 'cost per km', 'warning'] },
      { id: 'sent', title: 'At the office', where: { path: '/fuel' }, anchor: 'testid:fuel-list', scene: 'scene-van-done',
        body: 'My fill-ups lists what you have recorded. At the office, with its reference, means it is in the branch’s expenses. No signal? It waits on the phone under Waiting for a signal and sends itself.',
        tip: 'A figure wrong? Say so in Team chat; the office undoes it and records it again.' }
    ],
    quiz: [
      { q: 'Where does a fill-up go?', options: ['Nowhere until month end', 'Straight to the branch’s expenses in Puriflow Ops', 'To the driver’s own notes'], answer: 1,
        why: 'Each fill-up lands in Expenses for the branch, with the van, the litres and the slip.' },
      { q: 'What proves a fill-up?', options: ['Nothing', 'A photo of the slip', 'The odometer alone'], answer: 1,
        why: 'The slip photo travels with the expense, so the office can check it.' },
      { q: 'The phone says 2,800 km since the last fill-up. You…', options: ['Change the odometer until the note goes', 'Check the slip, and save it if it is right', 'Throw the slip away'], answer: 1,
        why: 'The note is a question, not a refusal: if the figures are right, Save anyway, and the office sees the note.' }
    ]
  },
  {
    id: 'phone', group: 'everyone', roles: ['driver', 'technician'], readers: ['management'], minutes: 2, look: 'reminder', scene: 'scene-app-check',
    title: 'No signal, updates, and the app on your phone',
    blurb: 'Working without signal, a new version, and installing the app.',
    steps: [
      { id: 'waiting', title: 'Waiting to send', scene: 'scene-van-done',
        body: 'Anything the phone could not send waits on Home under Waiting to send and goes by itself when the signal is back. Nothing you signed is lost.',
        keywords: ['offline', 'signal', 'waiting', 'sync'] },
      { id: 'reload', title: 'A new version is ready', scene: 'scene-app-check',
        body: 'When the office changes the app, a bar says a new version is ready. Press Reload when you are between stops; what is waiting to send stays on the phone.',
        keywords: ['update', 'version', 'reload'] },
      { id: 'install', title: 'Install the app', anchor: 'testid:account-menu', scene: 'scene-my-deliveries',
        body: 'Account (your initials, top right) → Install the app puts it on your home screen so it opens like any app. On an iPhone use Share → Add to Home Screen.',
        keywords: ['install', 'home screen', 'iphone'] }
    ],
    quiz: [
      { q: 'A bar says a new version is ready while you are at a customer. You…', options: ['Reload at once', 'Finish the stop, then Reload', 'Ignore it for a week'], answer: 1,
        why: 'Reload between stops; nothing waiting to send is lost.' }
    ]
  },

  /* ── Technicians ─────────────────────────────────────────────────── */
  {
    id: 'tech-start', group: 'start', roles: ['technician'], readers: ['management'], minutes: 2, look: 'welcome', scene: 'scene-tech-order',
    title: 'Let’s get started (technicians)',
    blurb: 'Your two lists, the jobs that are yours, and where this guide lives.',
    steps: [
      { id: 'home', title: 'Home: today’s jobs', where: { path: '/technician' }, anchor: 'nav:/technician', scene: 'scene-tech-order',
        body: 'Your jobs for the day in two lists: filter services and installations. A job given to you by name shows for you alone.' },
      { id: 'filters', title: 'Filter service', where: { path: '/technician/filter-service' }, anchor: 'nav:/technician/filter-service', scene: 'scene-tech-filters',
        body: 'Customers whose filters or membrane are due. Open one to see the system and the parts the office expects you to change.',
        keywords: ['filter', 'service', 'membrane'] },
      { id: 'installs', title: 'Installations', where: { path: '/technician/installations' }, anchor: 'nav:/technician/installations', scene: 'scene-tech-site',
        body: 'New systems to fit. Kept apart from services so a job is never completed as the wrong kind.' },
      { id: 'help', title: 'Help is always here', where: { path: '/technician' }, anchor: 'testid:help-me', scene: 'scene-help',
        body: 'Help, at the top of every screen, opens a panel at the right with the topics of this screen and a search. Every tutorial and your progress are under Account → Tutorials & training.' }
    ],
    quiz: [
      { q: 'Why are filter services and installations two lists?', options: ['No reason', 'So a job is never completed as the wrong kind', 'To save space'], answer: 1,
        why: 'Different jobs on different days; mixing them invites a mistake.' }
    ]
  },
  {
    id: 'jobcard', group: 'technician', roles: ['technician'], readers: ['management'], minutes: 4, look: 'pointing', scene: 'scene-tech-record',
    title: 'The job card, step by step',
    blurb: 'Check in, tick the parts, materials and notes, check out, signatures.',
    steps: [
      { id: 'open', title: 'Open the job card', where: { prefix: '/jobcard/' }, scene: 'scene-tech-site',
        body: 'From the job, press Open job card. The customer, the system and the parts the office set for this job are already on it.' },
      { id: 'in', title: 'Check in when you arrive', where: { prefix: '/jobcard/' }, scene: 'scene-tech-select',
        body: 'Press Check in at the door: the time is recorded, and the hours on the card are worked out from it.' },
      { id: 'parts', title: 'Tick each part as you fit it', where: { prefix: '/jobcard/' }, scene: 'scene-tech-filters',
        body: 'Tick each filter or part you changed, or mark it Not applicable. The office’s filter status moves on your ticks, so tick only what you really fitted.',
        tip: 'A part you did not change is Not applicable — never ticked “to be safe”.', keywords: ['parts', 'filters', 'tick', 'status'] },
      { id: 'notes', title: 'Materials and notes', where: { prefix: '/jobcard/' }, scene: 'scene-tech-record',
        body: 'Add anything used beyond the parts above, and notes the office should read: the water pressure, a leak, what to bring next time.' },
      { id: 'save', title: 'Save progress, and Make changes', where: { prefix: '/jobcard/' }, anchor: 'testid:save-progress', scene: 'scene-tech-record',
        body: 'Called away, or waiting for a part? Press Save progress: it says Saving…, then “✓ Progress saved” with the time, and your ticks and notes are kept — on the server, or on the phone until there is signal. The card stays as saved; press Make changes to edit it again. If saving fails it says why and nothing is lost.',
        keywords: ['save progress', 'saved', 'make changes', 'edit', 'progress'] },
      { id: 'out', title: 'Check out, then signatures', where: { prefix: '/jobcard/' }, scene: 'scene-tech-done',
        body: 'Check out when you leave. The customer signs, you sign, and the job card is closed and locked. The office receives it at once; you can open it to print or save a PDF copy.',
        keywords: ['check out', 'signature', 'pdf', 'locked'] }
    ],
    quiz: [
      { q: 'What moves the office’s filter status to OK?', options: ['The office guessing', 'Your ticks on the job card', 'The date'], answer: 1,
        why: 'The status moves on your ticks, so tick only what you fitted.' },
      { q: 'Can a signed job card be changed?', options: ['Yes', 'No — it is closed and locked', 'Only by you'], answer: 1,
        why: 'Once both sign, the job card is locked; open it to print or save a PDF.' },
      { q: 'You saved progress and need to correct a tick. You press…', options: ['Save progress again', 'Make changes', 'Check out'], answer: 1,
        why: 'Saved work is shown as saved; Make changes opens it for editing again.' }
    ]
  },

  /* ── Management ─────────────────────────────────────────────────── */
  {
    id: 'mgmt-start', group: 'management', roles: ['management'], minutes: 4, look: 'welcome', scene: 'scene-my-deliveries',
    title: 'The management view',
    blurb: 'The overview, customer records, tracking, the app’s wording and the team’s logins.',
    steps: [
      { id: 'overview', title: 'Overview', where: { path: '/mgmt' }, anchor: 'nav:/mgmt', scene: 'scene-on-track',
        body: 'Today’s figures: the bottle account, the collection rate, bottles per delivery, water delivered and refill demand by area, and the link to Puriflow Ops.' },
      { id: 'customers', title: 'Customer records', where: { path: '/mgmt/customers' }, anchor: 'nav:/mgmt/customers', scene: 'scene-review',
        body: 'Every customer the office has sent. Open one to correct the address, area, contact details, monthly bottles, water and the delivery notes drivers see.',
        tip: 'Contact details are stored centrally and never shown on a driver’s phone.' },
      { id: 'tracking', title: 'Driver tracking', where: { path: '/mgmt/tracking' }, anchor: 'nav:/mgmt/tracking', scene: 'scene-route-phone',
        body: 'Each van on duty on the map, pointing the way it is going; a faded van has not reported for two minutes. Only drivers on duty with the app open are shown.' },
      { id: 'content', title: 'The app’s wording', where: { path: '/mgmt/content' }, anchor: 'nav:/mgmt/content', scene: 'scene-app-check',
        body: 'Change the app’s name and the section names on everyone’s phone. Leave a field empty to go back to the default.' },
      { id: 'passwords', title: 'Team logins', where: { path: '/mgmt/passwords' }, anchor: 'nav:/mgmt/passwords', scene: 'scene-key-tasks',
        body: 'Unlock with your fingerprint or PIN, or the authorisation code. Then add a driver, a technician or a manager (a name, the kind of login and a login code; a one-time password is shown once), rename someone (their name or the code they sign in with: the password stays), switch a login off or back on, reset a password, or delete a switched-off login. Once the owner’s login is marked, only the owner does these. Tell a password in person or by phone, never by message.',
        keywords: ['password', 'reset', 'authorisation code', 'fingerprint', 'passkey', 'add a driver', 'add a technician', 'new driver', 'rename', 'login code', 'username', 'switch off', 'delete', 'owner'] }
    ],
    quiz: [
      { q: 'A driver forgot their password. You…', options: ['Send it by WhatsApp', 'Reset it with the authorisation code and tell them in person or by phone', 'Make them a new login'], answer: 1,
        why: 'Passwords are reset with the code and never sent by message.' },
      { q: 'A new driver starts on Monday. Where do you give them a login?', options: ['Ask for a new version of the app', 'Settings → Team logins → Add a driver, with the authorisation code', 'Share your own login'], answer: 1,
        why: 'Team logins adds drivers, technicians and managers; the one-time password is shown once, and they choose their own at first sign-in.' },
      { q: 'Which vans show on the tracking map?', options: ['All vans, always', 'Drivers on duty with the app open', 'Only yesterday’s'], answer: 1,
        why: 'Only drivers on duty with the app open share their position.' }
    ]
  },
  {
    id: 'mgmt-training', group: 'management', roles: ['management'], minutes: 2, look: 'hero', scene: 'scene-trained',
    title: 'Training the team',
    blurb: 'Who has finished what, and the questions in each knowledge check.',
    steps: [
      { id: 'team', title: 'The team’s progress', where: { path: '/training' }, anchor: 'testid:training-view-progress', scene: 'scene-champion',
        body: 'Progress shows your own tutorials and, below, the team: each driver and technician with how many tutorials they finished and when they last opened one. Read-only: progress is each person’s own.' },
      { id: 'read', title: 'Read what the team is taught', where: { path: '/training' }, anchor: 'testid:training-view-tutorials', scene: 'scene-key-tasks',
        body: 'Under Tutorials, What the team does holds the drivers’ and technicians’ tutorials. Open one to read it step by step, as they see it.' },
      { id: 'questions', title: 'Change a knowledge check', where: { path: '/training' }, anchor: 'testid:training-view-questions', scene: 'scene-checklist',
        body: 'Questions lets you reword a question, its answers or which answer is right. Reset brings the app’s own questions back.' }
    ],
    quiz: [
      { q: 'Can you change a driver’s progress?', options: ['Yes', 'No — progress is each person’s own; you read it', 'Only on Fridays'], answer: 1,
        why: 'The team view is read-only.' }
    ]
  },

  /* ── Everyone ───────────────────────────────────────────────────── */
  {
    id: 'account', group: 'everyone', roles: ['driver', 'technician', 'management'], minutes: 1, look: 'reminder', scene: 'scene-app-check',
    title: 'Your account',
    blurb: 'Your password, light or dark, and logging out.',
    steps: [
      { id: 'menu', title: 'Your initials, top right', anchor: 'testid:account-menu', scene: 'scene-my-deliveries',
        body: 'Tap your initials: who is signed in, Change my password, Tutorials & training, Install the app and Log out.',
        keywords: ['account', 'password', 'log out'] },
      { id: 'theme', title: 'Light or dark', anchor: 'testid:theme-toggle', scene: 'scene-app-check',
        body: 'The sun or moon beside it switches the screen between light and dark. Dark is easier on the eyes at night.' },
      { id: 'password', title: 'Your own password', where: { path: '/account' }, scene: 'scene-key-tasks',
        body: 'Change my password asks for the old one and a new one. This phone stays signed in; any other device is signed out.',
        tip: 'Never share your password; the office never asks for it.' }
    ],
    quiz: [
      { q: 'Someone phones and asks for your password “for the office”. You…', options: ['Tell them', 'Never share it — the office never asks', 'Send it by message'], answer: 1,
        why: 'Your password is yours alone; the office resets it if needed and never asks for it.' }
    ]
  }
];

export const TRAINING_GROUPS: { id: Tutorial['group']; label: string }[] = [
  { id: 'start', label: 'Getting started' },
  { id: 'day', label: 'Your day' },
  { id: 'deliver', label: 'At the customer' },
  { id: 'technician', label: 'Job cards' },
  { id: 'management', label: 'Management' },
  { id: 'everyone', label: 'For everyone' }
];

/* The starting points on Get started, per role. */
export const TRAINING_STARTS: { id: string; label: string; sub: string }[] = [
  { id: 'day', label: 'Your day', sub: 'On duty, the load, off duty' },
  { id: 'round', label: 'Run sheet', sub: 'The round and your lists' },
  { id: 'deliver', label: 'Delivering', sub: 'Check, deliver, take payment' },
  { id: 'sign', label: 'Signatures', sub: 'Proof of delivery and the note' },
  { id: 'not-delivered', label: 'Couldn’t deliver', sub: 'Tell the office why' },
  { id: 'jobcard', label: 'The job card', sub: 'Check in, parts, sign' },
  { id: 'safety', label: 'Safety', sub: 'On the road and lifting' },
  { id: 'mgmt-start', label: 'Management', sub: 'Overview, records, tracking' },
  { id: 'mgmt-training', label: 'The team', sub: 'Progress and questions' }
];
