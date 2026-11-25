/* ══════════════════════════════════════════════════════════════════
   LEVEL 2 ON THE PHONE — the workflows, start to finish (v101)

   The office, 5 October: "double check that the revised tutorial sections
   have been included in the driver's app as well." Puriflow Ops' manual
   teaches each job in the Level 2 specification's eleven parts (v100);
   these are the same, for the jobs done on this app — the driver's, the
   technician's and management's — each shown to the people who do it
   (and Management reads the team's).

     start       1  where the job begins
     need        2  what must be at hand or entered
     choose      3  the choices that matter, and why
     watch       4  warnings and what it depends on
     steps       5  the actions, in order
     then        6  what the app does next
     effects     7  what it reaches — the office, the customer
     verify      8  how to know it is done
     incomplete  9  what happens when it is not finished
     fix        10  how to put it right
     next       11  the next step

   [[A label]] is a button or field to look for, drawn as one on the page
   and checked against this app's own code (tests/v101-driver-workflows.mjs
   in Puriflow Ops), so a workflow never names a control that is not there.
   ══════════════════════════════════════════════════════════════════ */
import type { Role } from '@puriflow/shared';
import type { QuizQuestion } from './content';

export interface Workflow {
  id: string;
  roles: Role[];
  /** Who reads it besides (Management reads what the team is taught). */
  readers?: Role[];
  title: string;
  start: string;
  need: string[];
  choose: [string, string][];
  watch: string[];
  steps: string[];
  then: string;
  effects: [string, string][];
  verify: string[];
  incomplete: string[];
  fix: [string, string][];
  next: string;
  keywords: string[];
  /** The check of understanding at the end (the addendum: "quizzes in both levels"). */
  check: QuizQuestion[];
}

/* v109 (the owner, 7 October: some headings read as if they were about
   something else): each part named for what the reader gets from it, in
   plain words, and the bands named so that none of them reads as a topic
   of its own ("Then" and "What happens" did). The same in Puriflow Ops. */
export const WORKFLOW_PARTS: [keyof Workflow, string][] = [
  ['start', 'Where it starts'], ['need', 'What you need'], ['choose', 'Choices that matter, and why'], ['watch', 'Watch out for'],
  ['steps', 'Step by step'], ['then', 'What the app does next'], ['effects', 'Who else it affects'],
  ['verify', 'How to know it is done'], ['incomplete', 'If it is not finished'], ['fix', 'How to put it right'], ['next', 'What to do next']
];
/* The eleven parts in five numbered sections, as Puriflow Ops shows them. */
export const WORKFLOW_BANDS: [string, (keyof Workflow)[]][] = [
  ['Before you start', ['start', 'need', 'choose', 'watch']],
  ['The steps', ['steps']],
  ['After you finish', ['then', 'effects', 'verify']],
  ['If it goes wrong', ['incomplete', 'fix']],
  ['What to do next', ['next']]
];
/** Each section's place on the page (the row of section buttons goes to it). */
export const WORKFLOW_BAND_IDS = ['before', 'steps', 'after', 'wrong', 'next'] as const;

const crew: Role[] = ['management'];

export const WORKFLOWS: Workflow[] = [
  /* ── Drivers ─────────────────────────────────────────────────────── */
  {
    id: 'driver-day', roles: ['driver'], readers: crew,
    title: 'Your working day: go on duty, count the load, go off duty',
    start: 'Home, when you reach the van in the morning.',
    need: ['Your login, and a tap on Truck or Bakkie (asked once a day).', 'The full bottles you are loading, counted by container and water.'],
    choose: [
      ['Go on duty', 'Starts your shift: the office sees where the van is while the app is open. Nothing is shared off duty.'],
      ['Count the load', 'What leaves the yard. The office’s bottle stock moves on this count, and the evening count is checked against it.']
    ],
    watch: [
      'Count what is really on the van, by container and water — not what the orders say.',
      'Off duty sends the day to the office: do it at the yard, once the van is counted back.'
    ],
    steps: [
      'Press [[Go on duty]].',
      'Press [[Count the load]], add each container and water ([[Add a container]]) with the full bottles, then [[Save the count]].',
      'Work your stops (the next workflow).',
      'Back at the yard: [[Go off duty]], count what came back (full still on the van, empties), then [[Send the count and the day]].'
    ],
    then: 'Home shows the van’s bottles through the day and what you have sent to the office. Off duty, the day — stops signed for, bottles out and empties back, cash and card taken — goes to the office as one summary.',
    effects: [
      ['The office', 'Bottle stock moves by your load and your count back; the day’s summary reaches the managers.'],
      ['Where the vans are', 'Your position, only while you are on duty with the app open.']
    ],
    verify: ['Home reads “Sent to the office today” with your day.', '[[Your day, as sent to the office]] lists the count and the stops.'],
    incomplete: ['Forgot to count the load: Home keeps the reminder; count before you leave the yard.', 'Went off duty without counting back: the office has no closing count — count it the next morning and tell the office in Team chat.'],
    fix: [['A count was wrong', '[[Count again]] before you send it; once sent, say so in Team chat.']],
    next: 'Open the first stop of the day.',
    keywords: ['duty', 'on duty', 'off duty', 'load', 'count', 'van', 'stock', 'morning', 'evening', 'send the day'],
    check: [
      { q: 'The orders say 40 bottles, but you loaded 44. What do you count?', options: ['40, what the orders say', '44, what is really on the van', 'Nothing until the evening'], answer: 1,
        why: 'The load is the physical count: the office’s bottle stock moves on it, and the evening count is checked against it.' },
      { q: 'When does the office get your day?', options: ['When you go on duty', 'When you go off duty and send the count and the day', 'At midnight by itself'], answer: 1,
        why: 'Going off duty, after counting back, sends the day — stops, bottles, money — as one summary.' }]
  },
  {
    id: 'driver-deliver', roles: ['driver'], readers: crew,
    title: 'Make a delivery: from the stop to the signatures',
    start: 'The stop, opened from the run sheet (rentals) or your list (refills, branded water, products).',
    need: ['The bottles really delivered and the empties really collected.', 'What was really handed over on each line of goods: Branded Water, packs, a product, a dispenser.', 'Any money taken at the door, how it was paid, and the receipt or reference.', 'The customer, to sign — and their name.'],
    choose: [
      ['Delivered and collected', 'Type what really moved — never rounded to the order. The office bills and moves the customer’s bottle account on your figures.'],
      ['Each line of goods', 'It starts at what was ordered. Lower it, or type the figure, when fewer were handed over — never above the order. The office bills and settles the rest on what you count.'],
      ['Packs of water with this visit', 'Packs the office added to a refill visit are listed under the visit, not as a stop of their own, and counted on the same screen. The customer signs once for both. Packs left at nought stay on your list: use Couldn’t deliver on them, with the reason.'],
      ['[[Money taken at the door]]', 'Only when the customer paid you: [[How it was paid]], [[Amount taken]] and the [[Receipt or reference]]. Left empty, nothing was taken.'],
      ['[[Dispenser service]]', 'Shown when the free service is due with this month’s water: tick it when done. Not done, the office keeps it due for next month.']
    ],
    watch: [
      'Read the delivery notes first: the gate code, where to leave the bottles.',
      'A first delivery to a new customer drops off and collects nothing: their contract bottles stay with them, not owed.',
      'A bottle order’s own line (“18.9L Re-mineralised × 4”) is counted under Bottles, not on the line.',
      'A refill marked “Collect empties from customer” is your trip to fetch their empties: nothing is delivered. “Customer collects in store” is only ever Branded Water or a product the customer fetches themselves.',
      'An order greyed “Opens [day]” or “Rescheduled — opens [day]” cannot be done before that day (the next workflow).',
      'Customer details are read-only here: corrections go to the office.'
    ],
    steps: [
      'Open the stop; read the delivery notes; [[Navigate with]] [[Google Maps]] or [[Waze]] if you need to.',
      'Press [[Fulfil this order]].',
      'Type the bottles delivered and the empties collected; tick [[They handed back empties]] on a delivery-only order if they did.',
      'On each line of goods, lower the count to what was really handed over; a short line says how many are short. Say why in the notes.',
      'Money at the door, if any; the dispenser service, if due; [[Take delivery photo (optional)]] if it helps.',
      'Press [[Fulfil order]]; the customer signs under [[Customer signature]] with their [[Name of person signing]]; you sign under [[Driver signature]].',
      'Press [[Complete delivery]], then [[Next stop]].'
    ],
    then: 'The delivery goes to the office at once with the signatures: the order closes as delivered, the customer’s bottle account moves by what you entered, money taken is recorded against the order, and the delivery note is ready.',
    effects: [
      ['The office', 'The order reads Delivered; the bottles, the money and the dispenser service land on the customer’s account.'],
      ['The customer', '[[Email note to customer]] sends the delivery note; [[Open delivery note]] shows it.'],
      ['Your Home', 'The stop counts as done; the van’s bottles move.']
    ],
    verify: ['The [[Delivery summary]] shows Completed with both signatures.', 'The stop reads Completed on the run sheet or your list.'],
    incomplete: [
      'No signal: the delivery is kept on the phone, “Waiting to send”, and sent by itself when there is signal — nothing to do again.',
      'Left before signing: nothing has gone to the office; open the stop and finish it.',
      'Nothing handed over at all cannot be signed for: it is not a delivery. Press [[Couldn\'t deliver]] and give the reason.'
    ],
    fix: [
      ['A signature went wrong', '[[Undo]] the last stroke, or [[Clear]] and sign again, before Complete delivery.'],
      ['A figure was wrong after completing', 'The record is closed on the phone: tell the office in Team chat with the order number; they correct it.']
    ],
    next: 'The next stop. At the end of the round, go off duty and send the day.',
    keywords: ['deliver', 'delivery', 'fulfil', 'sign', 'signature', 'bottles', 'empties', 'cash', 'payment', 'money', 'photo', 'delivery note', 'exchange', 'refill', 'short', 'handed over', 'fewer', 'branded'],
    check: [
      { q: 'The order says 4 out and 4 back, but the customer only had 3 empties. What do you enter?', options: ['4 and 4, as ordered', '4 out and 3 back, what really moved', 'Cancel the order'], answer: 1,
        why: 'The office bills and moves the bottle account on your figures, so they must be what really happened.' },
      { q: 'The customer paid you R300 cash. Where does it go?', options: ['Nowhere — tell the office later', 'Money taken at the door: Cash, R300 and the receipt', 'In the delivery notes'], answer: 1,
        why: 'Recorded on the phone it reaches the office with the signed delivery, against that order — nobody types it twice.' },
      { q: '600 branded bottles were ordered, but the customer took 580. What do you do?', options: ['Leave it at 600', 'Type 580 on the line and say why in the notes', 'Cancel the order'], answer: 1,
        why: 'The customer signs for what was handed over, and the office settles the 20 — a credit, the rest sent, or closed with the reason.' }]
  },
  {
    id: 'driver-opens', roles: ['driver', 'technician'], readers: crew,
    title: 'An order shown greyed out, marked “Opens [day]”',
    start: 'Any list → Coming up (orders sent early wait there, greyed, until their day), or the stop itself.',
    need: ['Nothing: the date is the office’s.'],
    choose: [
      ['“Opens [day]”', 'The office planned it for that day (the office, 5 October: an order opens on its delivery date). It is on your phone early so you can plan.'],
      ['“Rescheduled — opens [day]”', 'The office moved it to that day.']
    ],
    watch: [
      'Until that day it cannot be fulfilled, marked couldn’t deliver, or checked in — the phone and the server both refuse it.',
      'A rental’s month’s own water is the exception: it may go from the 25th.'
    ],
    steps: ['Leave it until its day: it opens on the phone by itself that morning.', 'If the customer wants it sooner, phone the office or say so in Team chat: they move it to today and it opens at once.'],
    then: 'On its day the order opens: the buttons come on and it is worked like any other.',
    effects: [['The office', 'Sees it waiting with the same words under its number.']],
    verify: ['On the day, the grey and the date are gone.'],
    incomplete: ['Still greyed on its day: pull the list down to refresh, or ask the office — it may have been moved again.'],
    fix: [['The customer is waiting at the door', 'Ask the office to move it to today; it opens as soon as they send it again.']],
    next: 'Work it on its day.',
    keywords: ['greyed', 'locked', 'opens', 'rescheduled', 'later', 'future', 'cannot open', 'not yet', 'date'],
    check: [
      { q: 'An order reads “Opens Fri 10 Oct”. It is Wednesday and you are at the door. You…', options: ['Fulfil it now', 'Ask the office to move it to today — it opens once they send it', 'Mark it couldn’t deliver'], answer: 1,
        why: 'Before its day it cannot be done or marked not delivered; moved to today, it opens at once.' },
      { q: 'What is the difference between “Opens …” and “Rescheduled — opens …”?', options: ['None', 'Planned for that day, or moved to it', 'One is cancelled'], answer: 1,
        why: 'Both open on their day; “Rescheduled” means the office moved it there.' }]
  },
  {
    id: 'driver-cant', roles: ['driver'], readers: crew,
    title: 'Couldn’t deliver: say why, and what happens next',
    start: 'The stop → [[Couldn\'t deliver]].',
    need: ['The reason, and what happened in a few words.'],
    choose: [['[[Reason]]', 'Nobody home, the customer refused, the address was wrong or could not be reached, the customer asked for another day… — the office acts on it.']],
    watch: ['Try first: phone the customer, check the delivery notes for the gate code.', 'Nothing is delivered or billed: the order stays open for the office to decide.'],
    steps: ['Press [[Couldn\'t deliver]].', 'Choose the reason and say what happened.', 'Press [[Send to the office]].'],
    then: 'The order reads Not delivered with your reason, on the phone and in the office; the office is told at once.',
    effects: [['The office', 'Sees it under Notifications with your reason; agrees a day with the customer and sends it again.']],
    verify: ['The stop shows the Not delivered card with your reason.'],
    incomplete: ['No signal: it is kept and sent by itself.'],
    fix: [['The customer turned up after all', '[[Deliver after all]] and fulfil it as usual.']],
    next: 'The next stop. The office sends the order again with its new day.',
    keywords: ['couldn’t deliver', 'cant deliver', 'not home', 'refused', 'wrong address', 'not delivered', 'reason'],
    check: [
      { q: 'Nobody is home and the phone goes unanswered. You…', options: ['Leave the bottles at the gate', 'Couldn’t deliver, choose the reason and send it to the office', 'Skip it without a word'], answer: 1,
        why: 'The office acts on the reason: it agrees a new day with the customer and sends the order again.' },
      { q: 'The customer arrives as you are leaving. You…', options: ['Raise a new order', 'Deliver after all, and fulfil it as usual', 'Phone the office first'], answer: 1,
        why: 'Deliver after all puts it back on the round, the same order.' }]
  },
  {
    id: 'team-chat', roles: ['driver', 'technician'], readers: crew,
    title: 'Ask the office a question in Team chat',
    start: 'The speech bubble at the top of the screen.',
    need: ['What you need, and the order number if it is about an order.'],
    choose: [['[[All]] or your branch', 'All reaches everyone at Puriflow; your branch reaches its office, drivers and technicians, and management only.'],
      ['[[Order number]]', 'Add it when the message is about one order: the office opens it from your message.']],
    watch: ['Use Team chat, not WhatsApp: it stays with the orders and the whole office sees it.'],
    steps: ['Open the chat.', 'Choose [[All]], or your branch for something only it needs.', 'Type in [[Message everyone…]] (or Message and your branch\'s name), add the order number if it helps, and press [[Send]].'],
    then: 'Whoever the chat you chose reaches sees it at once; answers arrive in the same chat.',
    effects: [['The office', 'Reads it in Puriflow Ops, in the chat at the top of every screen.']],
    verify: ['Your message is in the chat with the time.'],
    incomplete: ['“Not sent. Try again.”: no signal — press Send again.'],
    fix: [['Wrong message', 'Send a correction straight after it.']],
    next: 'Carry on with the round; the badge tells you when there is an answer.',
    keywords: ['chat', 'message', 'office', 'help', 'ask', 'sick', 'move my orders'],
    check: [
      { q: 'You are sick tomorrow. How do you tell the office?', options: ['WhatsApp a friend in the office', 'Team chat, so the office moves your orders', 'Do nothing'], answer: 1,
        why: 'Team chat stays with the orders and the whole office sees it; they move your orders to another driver.' }]
  },

  /* ── Technicians ─────────────────────────────────────────────────── */
  {
    id: 'tech-jobcard', roles: ['technician'], readers: crew,
    title: 'Complete a job card: from check-in to the signatures',
    start: 'Home → [[Filter service]] or [[Installations]] → the job → [[Open job card]].',
    need: ['The parts on the job card, each fitted or replaced — or not applicable.', 'Any materials used, and what was done.', 'The customer, to sign.'],
    choose: [
      ['[[For you]] or [[For any technician]]', 'Jobs the office gave you, and jobs for nobody yet: the first technician to check in to one takes it.'],
      ['Each part', 'Tick only what you really fitted or replaced: only ticked parts move at the office (a service: Replaced; an installation: Fitted). [[Not applicable]] for a part that does not apply.']
    ],
    watch: [
      'An installation with nothing fitted reads “Installation not completed” in the office: no filter dates start.',
      'A job greyed “Opens [day]” cannot be checked in before its day.',
      'Once both sign, the job card is closed and locked on the phone.'
    ],
    steps: [
      'Open the job card and press [[Check in]] when you arrive.',
      'Tick each part as you fit or replace it; add [[Materials and parts]] (what each is) and what was done.',
      'Leaving before it is finished? [[Save progress]]: the office can see it; [[Make changes]] to carry on.',
      'Press [[Check out]] when you leave.',
      'You sign under [[Technician signature]]; the customer under [[Customer signature]] with their name; press [[Complete job card]].'
    ],
    then: 'The signed job card reaches the office at once: each ticked part reads OK with its next date, the visit is in the service history, and an installation reads installed with its clocks started.',
    effects: [
      ['The office', 'Water Treatment: the parts, the visit and the installation date move on your ticks alone.'],
      ['The customer', '[[Email job card to customer]] sends them the signed job card.']
    ],
    verify: ['The job card reads Completed and is locked.', 'Home counts it under Completed.'],
    incomplete: [
      'Saved, not closed: Home lists it under Checked in, not yet closed — open it and finish.',
      'No signal: the work is kept and sent when there is signal.'
    ],
    fix: [['A tick was wrong before signing', '[[Make changes]] and correct it.'], ['Something missed after signing', 'The card is locked: tell the office; they raise a new service order.']],
    next: 'The next job on your list.',
    keywords: ['job card', 'service', 'installation', 'filters', 'parts', 'check in', 'check out', 'save progress', 'signature', 'technician'],
    check: [
      { q: 'You replaced the sediment filter but not the carbon. What do you tick?', options: ['Both, to be safe', 'Only the sediment filter', 'Neither'], answer: 1,
        why: 'Only ticked parts move at the office: a tick “to be safe” reads OK without being changed.' },
      { q: 'You must leave halfway through a job. You…', options: ['Sign and come back', 'Save progress, then Make changes when you return', 'Phone the office'], answer: 1,
        why: 'Save progress keeps the work, the office can see it, and the card is not closed.' }]
  },

  /* ── Management ──────────────────────────────────────────────────── */
  {
    id: 'mgmt-logins', roles: ['management'],
    title: 'Add a driver, technician or manager (Team logins)',
    start: 'Management → [[Team logins]].',
    need: ['The authorisation code.', 'Their name, the kind of login, and a login code.'],
    choose: [
      ['[[Kind of login]]', 'A driver gets the round and the delivery lists; a technician gets filter services and installations; a manager gets this side of the app.'],
      ['[[Login code]]', 'What they sign in with — and, for a technician, what the office needs to send them their job cards.']
    ],
    watch: [
      'For a technician’s job cards to land on their phone, give the office their login code: a Senior Manager enters it under Puriflow Ops → Settings → Service defaults → Technicians → Driver App login.',
      'For the office to send orders to a new driver, the driver is also added in Puriflow Ops under Settings → Fleet & routes.'
    ],
    steps: ['[[Use fingerprint or PIN]], or type the authorisation code and press [[Unlock with the code]].', '[[Add a driver]], [[Add a technician]] or [[Add a manager]]: [[Their name]], the kind and the login code.', 'Press [[Add login]] and note the one-time password shown; give it to them in person or by phone.'],
    then: 'The login can sign in at once and must choose their own password the first time.',
    effects: [['Puriflow Ops', 'Orders reach the new driver once the office lists them; a technician’s job cards once their login code is set there.'], ['Notifications', 'The new login, for the Senior Managers.']],
    verify: ['The new login is listed under Team logins with its kind.'],
    incomplete: ['A password never given: they cannot sign in — use [[Set a new password]] and tell them in person.'],
    fix: [['Wrong name or kind', 'Correct it on the login and save; switch off a login made by mistake.']],
    next: 'Tell the office the new login code.',
    keywords: ['team logins', 'add driver', 'add technician', 'login', 'password', 'authorisation code', 'new driver'],
    check: [
      { q: 'You added a technician. Their job cards still go to every technician. What is missing?', options: ['Nothing', 'Their login code in Puriflow Ops → Settings → Service defaults → Technicians', 'A new phone'], answer: 1,
        why: 'The office sends a technician’s job cards to the login code set there.' }]
  },
  {
    id: 'mgmt-watch', roles: ['management'],
    title: 'Follow the day: the overview, the vans and the customers',
    start: 'Management → [[Operations overview]], [[Driver tracking]] and [[Customer records]].',
    need: ['Nothing to type: the overview reads the day as it happens.'],
    choose: [
      ['[[Driver tracking]]', 'Where each van is, while its driver is on duty with the app open.'],
      ['[[Customer records]]', 'A customer’s address, delivery notes for the driver, quota and water — corrected here reach the drivers’ phones.']
    ],
    watch: ['Contact details are management’s only and are never shown on a driver’s phone.', '[[Test the link]] checks the connection to Puriflow Ops when orders are not arriving.'],
    steps: ['Open the overview for the day’s stops, bottles and money.', 'Open Driver tracking to see the vans.', 'Correct a customer’s delivery notes under Customer records → [[Save customer record]].'],
    then: 'The overview updates as stops are signed; a corrected record reaches the driver with their next order.',
    effects: [['Puriflow Ops', 'Delivered orders and the day’s summaries arrive there by themselves.']],
    verify: ['The overview’s figures move as the round goes.'],
    incomplete: ['No live position: the driver is off duty, or the app is closed on their phone.'],
    fix: [['Orders not arriving from the office', 'Test the link, then tell the office what it says.']],
    next: 'End of day: each driver’s summary.',
    keywords: ['overview', 'tracking', 'vans', 'where', 'customer records', 'delivery notes', 'test the link'],
    check: [
      { q: 'A van has no live position on Driver tracking. Most likely…', options: ['The van is stolen', 'The driver is off duty, or the app is closed', 'The office switched it off'], answer: 1,
        why: 'A position is shared only while the driver is on duty with the app open.' }]
  }
];

/** The workflows this person does. */
export const workflowsFor = (role: Role | undefined) => (role ? WORKFLOWS.filter((w) => w.roles.includes(role)) : []);
/** What they may read besides: Management reads the team's. */
export const workflowReading = (role: Role | undefined) =>
  (role ? WORKFLOWS.filter((w) => !w.roles.includes(role) && (w.readers ?? []).includes(role)) : []);
/** [[A label]] as plain words. */
export const workflowPlain = (t: string) => String(t ?? '').replace(/\[\[([^\]]+)\]\]/g, '$1');
/** Every word in a workflow, for the search. */
export const workflowWords = (w: Workflow) =>
  workflowPlain([w.title, w.start, ...w.need, ...w.choose.flat(), ...w.watch, ...w.steps, w.then, ...w.effects.flat(),
    ...w.verify, ...w.incomplete, ...w.fix.flat(), w.next, ...w.keywords].join(' ')).toLowerCase().replace(/[’']/g, '\'');
/** The workflows matching every word typed, best first (a title word counts most). */
export function workflowSearch(q: string, list: Workflow[]) {
  const terms = q.toLowerCase().replace(/[’']/g, '\'').split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  return list.map((w) => {
    const hay = workflowWords(w);
    const title = w.title.toLowerCase().replace(/[’']/g, '\'');
    let score = 0;
    for (const t of terms) { if (!hay.includes(t)) return { w, score: 0 }; score += title.includes(t) ? 3 : 1; }
    return { w, score };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).map((x) => x.w);
}
