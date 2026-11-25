import type { Delivery, JobCard } from '@puriflow/shared';
import { calloutStatement, materialsByGroup, materialWords } from '@puriflow/shared';
import { balanceShort, balanceText, companyBlock, packsWords } from '@puriflow/shared';
import { Mailbox, imapFromEnv, type MailboxConfig } from './mailbox.js';

export interface DeliveryNoteContext {
  delivery: Delivery;
  reference: string;
  customerName: string;
  address: string;
  driverName: string;
  vehicleRegistration: string | null;
  /** What was handed over; `ordered` when known, so a short line says so (v111). */
  productLines: { name: string; qty: number; ordered?: number | null }[];
  /** v112 (BW-09): Branded Water — each line in packs of 24 as well as bottles. */
  inPacks?: boolean;
  /** v143: where the customer rates this delivery (Good, OK or Poor), on the office's site. */
  rateUrl?: string | null;
}

export interface EmailProvider {
  name: string;
  /** False when nothing would actually reach the customer. */
  ready: boolean;
  send(to: string, subject: string, body: string): Promise<{ ok: boolean; providerMessageId?: string; error?: string }>;
  /** Signs in to the mail server without sending anything (start-up check). */
  verify?(): Promise<{ ok: boolean; error?: string; imap?: { ok: boolean; folder?: string; error?: string } | null }>;
}

/* The same test the rest of this server uses for "this is the live
   service": Render sets RENDER=true and does not set NODE_ENV. */
const IS_LIVE = () => process.env.NODE_ENV === 'production' || process.env.RENDER === 'true';

/**
 * For the suites on a laptop: logs what would go out and says it went.
 * Never on the live service — there it used to tell a driver "Email
 * sent" while nothing reached the customer (two delivery notes on 29
 * and 30 September went nowhere). See NotConnected below.
 */
class StubEmailProvider implements EmailProvider {
  name = 'stub';
  ready = true;
  async send(to: string, subject: string, body: string) {
    console.log(`[email:stub] would send to ${to}\nSubject: ${subject}\n${body}\n`);
    return { ok: true, providerMessageId: `stub-${Date.now()}` };
  }
}

export const EMAIL_NOT_CONNECTED =
  'Emailing is not switched on yet, so nothing was sent. The signed note is kept on the order; show it to the customer on the screen, or ask the office to send it.';

/** The live service with no mail server set: says so, and sends nothing. */
class NotConnectedEmailProvider implements EmailProvider {
  name = 'none';
  ready = false;
  constructor(private why: string) {}
  async send() {
    return { ok: false, error: EMAIL_NOT_CONNECTED };
  }
  get reason() { return this.why; }
}

/**
 * Puriflow's own mailbox, through its mail server (SMTP) — the account
 * the office already has (the website host's cPanel mail). Set on the API
 * service in Render:
 *   SMTP_HOST   mail.puriflow.co.za
 *   SMTP_PORT   465 (SSL/TLS)
 *   SMTP_USER   the mailbox's sign-in, e.g. hello@example.com
 *   SMTP_PASS   its password (typed into Render by the owner, nowhere else)
 *   EMAIL_FROM  optional, e.g. Puriflow <hello@example.com>
 *   EMAIL_REPLY_TO optional, where a customer's reply should land
 * v134: and every note sent is filed in the mailbox's Sent folder over
 * IMAP (993, SSL/TLS, the same mailbox and password; IMAP_HOST,
 * IMAP_PORT, IMAP_SENT_FOLDER or MAIL_SENT_COPY=off only to change that),
 * so Outlook shows it (services/mailbox.ts).
 * Nothing else changes: the routes ask for a provider and get this one.
 */
class SmtpEmailProvider implements EmailProvider {
  name = 'smtp';
  ready = true;
  private box: Mailbox;
  constructor(cfg: MailboxConfig) {
    this.box = new Mailbox(cfg);
  }
  get sentCopies() { return this.box.sentCopies; }
  async verify() {
    const r = await this.box.check();
    return r.smtp.ok ? { ok: true, imap: r.imap } : { ok: false, error: r.smtp.error, imap: r.imap };
  }
  async send(to: string, subject: string, body: string) {
    try {
      const r = await this.box.send(to, subject, body);
      if (!r.ok) {
        console.error(`[email:smtp] not sent: ${r.error}`);
        return { ok: false, error: 'The mail server did not accept the email, so it was not sent. Try again in a minute; if it keeps failing, tell the office.' };
      }
      void r.copy.then((c) => { if (!c.filed) console.error(`[email] sent, but not filed in Sent: ${c.why}`); });
      return { ok: true, providerMessageId: r.messageId };
    } catch (err) {
      console.error(`[email:smtp] not sent: ${err instanceof Error ? err.message : String(err)}`);
      return { ok: false, error: 'The mail server did not accept the email, so it was not sent. Try again in a minute; if it keeps failing, tell the office.' };
    }
  }
}

const trimmed = (key: string) => (process.env[key] ?? '').trim();

let cached: { key: string; provider: EmailProvider } | null = null;

export function getEmailProvider(): EmailProvider {
  const kind = trimmed('EMAIL_PROVIDER').toLowerCase();
  const host = trimmed('SMTP_HOST');
  const key = [kind, host, trimmed('SMTP_PORT'), trimmed('SMTP_USER'), trimmed('SMTP_PASS').length, trimmed('EMAIL_FROM'), trimmed('EMAIL_REPLY_TO'), IS_LIVE(),
    trimmed('IMAP_HOST'), trimmed('IMAP_PORT'), trimmed('IMAP_USER'), trimmed('IMAP_PASS').length, trimmed('IMAP_SENT_FOLDER'), trimmed('MAIL_SENT_COPY'), trimmed('IMAP_SECURE')].join('|');
  if (cached?.key === key) return cached.provider;
  let provider: EmailProvider;
  /* A mail server named is a mail server meant: the Blueprint still
     says EMAIL_PROVIDER=stub, and typing SMTP_HOST is enough. */
  if (kind === 'none') {
    provider = new NotConnectedEmailProvider('EMAIL_PROVIDER is none');
  } else if (kind === 'smtp' || (host && (kind === '' || kind === 'stub'))) {
    const user = trimmed('SMTP_USER');
    /* "Puriflow <hello@example.com>": the customer sees the name. */
    const from = trimmed('EMAIL_FROM') || (user ? `Puriflow <${user}>` : '');
    if (!host) provider = new NotConnectedEmailProvider('SMTP_HOST is not set');
    else if (!from) provider = new NotConnectedEmailProvider('neither EMAIL_FROM nor SMTP_USER is set, so there is no address to send from');
    /* The mailbox is named but its password is not in yet: not a mail
       server that will refuse every note, but emailing not switched on. */
    else if (user && !process.env.SMTP_PASS) provider = new NotConnectedEmailProvider(`SMTP_PASS (the password for ${user}) is not set`);
    else {
      const port = Number(trimmed('SMTP_PORT')) || 465;
      provider = new SmtpEmailProvider({
        host,
        port,
        secure: port === 465,
        user: user || undefined,
        pass: process.env.SMTP_PASS,
        from,
        replyTo: trimmed('EMAIL_REPLY_TO') || undefined,
        imap: imapFromEnv(host, user || undefined, process.env.SMTP_PASS)
      });
    }
  } else if (kind === '' || kind === 'stub') {
    provider = IS_LIVE()
      ? new NotConnectedEmailProvider('no mail server is set (SMTP_HOST)')
      : new StubEmailProvider();
  } else {
    provider = new NotConnectedEmailProvider(`EMAIL_PROVIDER "${kind}" is not one this server knows (use smtp)`);
  }
  cached = { key, provider };
  return provider;
}

/** One line for the start-up log. Never the password. */
export function emailStatusLine(): string {
  const p = getEmailProvider();
  if (p instanceof SmtpEmailProvider) {
    const user = trimmed('SMTP_USER');
    return `[email] delivery notes go out through ${trimmed('SMTP_HOST')}:${Number(trimmed('SMTP_PORT')) || 465} from ${trimmed('EMAIL_FROM') || (user ? `Puriflow <${user}>` : '')}${p.sentCopies ? ', each filed in Sent (IMAP)' : ''}`;
  }
  if (p instanceof NotConnectedEmailProvider) return `[email] NOT CONNECTED — ${p.reason}; drivers are told nothing can be sent`;
  return '[email] stub: notes are logged here, not sent (local runs only)';
}

/**
 * At start-up: does the mail server accept the sign-in? Said in the log,
 * so that whether delivery notes will reach customers can be read on
 * Render without sending anyone anything. Never logs the password.
 */
export async function checkEmailOnStart(): Promise<void> {
  const p = getEmailProvider();
  if (!p.verify) return;
  const r = await p.verify();
  const user = trimmed('SMTP_USER') || 'the mailbox';
  console.log(r.ok
    ? `[email] the mail server accepted the sign-in for ${user}: delivery notes will reach customers`
    : `[email] the mail server refused the sign-in for ${user}: ${(r.error ?? '').slice(0, 240)}`);
  if (r.imap) console.log(r.imap.ok
    ? `[email] copies of what is sent go to "${r.imap.folder}" (Outlook's Sent)`
    : `[email] copies for Sent cannot be filed: ${(r.imap.error ?? '').slice(0, 240)}`);
}

/**
 * What a driver or technician may see of a customer's address. They are
 * not given customers' contact details (IMPLEMENTATION.md, the
 * technician role); enough to confirm it at the door is enough:
 * "th••••@gmail.com". Management sees it whole.
 */
export function maskEmail(address: string | null | undefined): string | null {
  const a = (address ?? '').trim();
  const at = a.lastIndexOf('@');
  if (at < 1) return a ? '••••' : null;
  const local = a.slice(0, at);
  const keep = local.length <= 2 ? 1 : 2;
  return `${local.slice(0, keep)}${'•'.repeat(Math.max(2, Math.min(6, local.length - keep)))}${a.slice(at)}`;
}

const looksLikeEmail = (a: string | null | undefined) => !!a && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a.trim());

/** The panel's facts for one customer, in what the person may see. */
export function emailTargetFor(customerEmail: string | null | undefined, role: string, auto: 'sending' | 'failed' | null = null) {
  const p = getEmailProvider();
  const onFile = looksLikeEmail(customerEmail);
  return {
    ready: p.ready,
    onFile,
    shown: onFile ? (role === 'management' ? customerEmail!.trim() : maskEmail(customerEmail)) : null,
    /* v134: the note is going to the customer by itself (services/noteEmail.ts), or that failed. */
    ...(auto ? { auto } : {})
  };
}

export const shownTo = (address: string | null | undefined, role: string) =>
  !address ? null : role === 'management' ? address : maskEmail(address);

export function renderDeliveryNoteText(ctx: DeliveryNoteContext): { subject: string; body: string } {
  const d = ctx.delivery;
  const lines = [
    `Delivery note ${ctx.reference}`,
    '',
    `Customer: ${ctx.customerName}`,
    `Address: ${ctx.address}`,
    `Delivered: ${ctx.productLines.map((l) => `${l.qty} x ${l.name}${typeof l.ordered === 'number' && l.ordered > l.qty ? ` (${l.ordered} ordered)` : ''}${ctx.inPacks ? ` — ${packsWords(l.qty)}` : ''}`).join(', ')}`,
    ctx.vehicleRegistration ? `Driver: ${ctx.driverName} (vehicle ${ctx.vehicleRegistration})` : `Technician: ${ctx.driverName}`,
    `Date: ${new Date(d.completedAt).toLocaleString()}`
  ];
  if (d.bottlesDelivered || d.bottlesCollected || d.bottlesClosing) {
    lines.push(
      '',
      'Bottle account',
      `Opening: ${balanceShort(d.bottlesOpening)}`,
      `Delivered: ${d.bottlesDelivered}`,
      `Collected: ${d.bottlesCollected}`,
      `Closing: ${d.bottlesClosing}`,
      balanceText(d.bottlesClosing)
    );
  }
  if (d.notes) lines.push('', `Notes: ${d.notes}`);
  lines.push('', `Signed on site by ${d.signeeName}. Puriflow — Drink well, live well.`);
  /* v143 (the owner, 20 October: "Three faces, every delivery"): one tap to say how it went. */
  if (ctx.rateUrl) lines.push('', `How was today's delivery? Tap to rate it: ${ctx.rateUrl}`);
  /* v112 (PROD-03), v113 (DOC-01): who the note is from — the spec's block. */
  lines.push('', ...companyBlock());
  return { subject: `Puriflow delivery note ${ctx.reference} — ${ctx.customerName}`, body: lines.join('\n') };
}

export interface JobCardEmailContext {
  jobCard: JobCard;
  reference: string;
  customerName: string;
  address: string;
  typeLabel: string;
  serviceType: string | null;
  /** V10.1 CO-1 (Stage C round 2, S3): a call-out — never "completed" or "the final record", with or without its brief. */
  callout?: boolean;
  /** Stage C round 4: a dispenser service — its checks as answered and the hand-back words the customer signed. */
  dispenser?: { item: string; checks: string[]; statement: string };
}

/**
 * Covers both cases from one template: an in-progress job (technician still on site or has
 * stepped out, work not yet signed off) and a closed one (final record). The wording is the
 * only thing that changes — same fields either way.
 */
/** V10.1 CO-8 (§I): the card's lines under their groups; a card from before CO-8 (no line has a group) reads as it did. */
function materialsText(ms: JobCard['materials']): string[] {
  if (!ms.length) return [];
  if (!ms.some((m) => m.group)) return ['', 'Materials / parts used:', ...ms.map((m) => `  ${m.qty} × ${m.description}${m.partModel ? ` (${m.partModel})` : ''}`)];
  return materialsByGroup(ms).flatMap((g) => ['', `${g.label}:`, ...g.lines.map((x) => `  ${materialWords(x.line)}`)]);
}

export function renderJobCardEmailText(ctx: JobCardEmailContext): { subject: string; body: string } {
  const jc = ctx.jobCard;
  const inProgress = jc.status !== 'closed';
  /* What was used and the technician's notes, on every card's email (Stage C round 5). */
  const usedAndNotes = [
    ...materialsText(jc.materials),
    ...(jc.jobNotes ? ['', `Notes: ${jc.jobNotes}`] : [])
  ];
  /* V10.1 CO-1 (Stage C S3): a call-out's email is its report as signed — never "completed" or "the final record" for a
     visit that was an assessment, or could not go ahead. */
  const r = jc.calloutReport;
  if (r && !inProgress) {
    const cl = [
      `Call-out report — ${r.purpose} — Job card ${jc.jobCardNo}`, '',
      `Reference: ${ctx.reference}`, `Customer: ${ctx.customerName}`, `Address: ${ctx.address}`, `Technician: ${jc.technicianName}`,
      r.systems.length ? `Systems: ${r.systems.join(', ')}` : '',
      '', `Outcome: ${r.outcome.label}${r.outcome.reason ? ` — ${r.outcome.reason}` : ''}`,
      ...(r.issues.length || r.findings.length ? ['', 'Found:', ...r.issues.map((x) => `  ${x}`), ...r.findings.map((f) => `  ${f.type}${f.where ? ` (${f.where})` : ''}: ${f.observation}`)] : []),
      ...(r.notTested.length ? ['', 'Not tested or not accessible:', ...r.notTested.map((x) => `  ${x}`)] : []),
      ...(r.outcome.next ? ['', `Next step: ${r.outcome.next}`] : []),
      ...usedAndNotes,
      '', `Signed on site by ${jc.signeeName}: "${r.statement}"`, 'Puriflow — Drink well, live well.', '', ...companyBlock()
    ].filter((x, i, a) => x !== '' || (i > 0 && a[i - 1] !== ''));
    return { subject: `Puriflow call-out report ${jc.jobCardNo} — ${ctx.customerName}`, body: cl.join('\n') };
  }
  const visit = !!ctx.callout;
  if (ctx.dispenser && !inProgress) {
    const d = ctx.dispenser;
    const dl = [`Dispenser service — ${d.item} — Job card ${jc.jobCardNo}`, '', `Reference: ${ctx.reference}`, `Customer: ${ctx.customerName}`,
      `Address: ${ctx.address}`, `Technician: ${jc.technicianName}`, '', 'Checks:', ...d.checks.map((x) => `  ${x}`), ...usedAndNotes, '',
      `Signed on site by ${jc.signeeName}: "${d.statement}"`, 'Puriflow — Drink well, live well.', '', ...companyBlock()];
    return { subject: `Puriflow dispenser service ${jc.jobCardNo} — ${ctx.customerName}`, body: dl.join('\n') };
  }
  const lines = [
    inProgress ? `Work in progress — Job card ${jc.jobCardNo}` : visit ? `Call-out — Job card ${jc.jobCardNo}` : `Job card ${jc.jobCardNo} — completed`,
    '',
    `Reference: ${ctx.reference}`,
    `Customer: ${ctx.customerName}`,
    `Address: ${ctx.address}`,
    `Job type: ${ctx.serviceType ?? ctx.typeLabel}`,
    `Technician: ${jc.technicianName}`,
    jc.checkInAt ? `Checked in: ${new Date(jc.checkInAt).toLocaleString()}` : '',
    jc.checkOutAt ? `Checked out: ${new Date(jc.checkOutAt).toLocaleString()}` : ''
  ].filter(Boolean);

  lines.push(...materialsText(jc.materials));
  if (jc.jobNotes) lines.push('', `Notes: ${jc.jobNotes}`);

  lines.push(
    '',
    inProgress
      ? 'This job is still in progress — this update reflects work so far and is not the final record.'
      : visit ? `Signed on site by ${jc.signeeName}: "${calloutStatement('inspection')}"` : `Signed on site by ${jc.signeeName}. This is the final record for this job.`,
    'Puriflow — Drink well, live well.',
    /* v113 (DOC-01): who the job card is from — the spec's block. */
    '',
    ...companyBlock()
  );
  return {
    subject: inProgress ? `Puriflow — progress update on job ${jc.jobCardNo}` : visit ? `Puriflow call-out ${jc.jobCardNo} — ${ctx.customerName}` : `Puriflow job card ${jc.jobCardNo} — ${ctx.customerName}`,
    body: lines.join('\n')
  };
}
