import nodemailer, { type Transporter } from 'nodemailer';
import { ImapFlow } from 'imapflow';

/**
 * v134 — Puriflow's own mailbox: send through it, and file what was sent.
 *
 * The owner, 15 October: mail.puriflow.co.za, SMTP 465 and IMAP 993, both
 * SSL/TLS; "We use Outlook". A note handed to the mail server by a program
 * is not put in the mailbox's Sent folder by the server, so Outlook never
 * showed the delivery notes the phones sent. Now each one, once the mail
 * server has taken it, is also filed in Sent over IMAP: the same message,
 * byte for byte, with the same Message-ID, so the office sees in Outlook
 * exactly what the customer got, and a reply threads with it.
 *
 * Puriflow Ops does the same (api/src/services/mail.ts there).
 */

const local = (host: string) => host === '127.0.0.1' || host === 'localhost' || host === '::1';

export interface MailboxConfig {
  host: string;
  port: number;
  secure: boolean;
  user?: string;
  pass?: string;
  from: string;
  replyTo?: string;
  imap: { host: string; port: number; secure: boolean; user: string; pass: string; folder?: string } | null;
}

/** "Puriflow <hello@example.com>" → "hello@example.com". */
export const addressIn = (from: string) => (from.match(/<([^<>\s]+@[^<>\s]+)>/)?.[1] ?? from).trim();

/** The IMAP side, from the environment: on whenever the mailbox signs in, unless MAIL_SENT_COPY=off. */
export function imapFromEnv(smtpHost: string, user: string | undefined, pass: string | undefined): MailboxConfig['imap'] {
  const env = (k: string) => (process.env[k] ?? '').trim();
  if (!user || !pass || env('MAIL_SENT_COPY').toLowerCase() === 'off') return null;
  const host = env('IMAP_HOST') || smtpHost;
  return {
    host,
    port: Number(env('IMAP_PORT')) || 993,
    /* 993 is SSL/TLS. Plain IMAP only to a test server on this machine. */
    secure: local(host) ? env('IMAP_SECURE') !== 'false' : true,
    user: env('IMAP_USER') || user,
    pass: process.env.IMAP_PASS || pass,
    ...(env('IMAP_SENT_FOLDER') ? { folder: env('IMAP_SENT_FOLDER') } : {})
  };
}

export type CopyResult = { filed: true; folder: string } | { filed: false; why: string };

/** Plain words for what a mail server said. The raw reply goes to the log only. */
export function mailProblem(err: unknown): string {
  const e = err as { code?: string; responseCode?: number; message?: string; authenticationFailed?: boolean };
  const msg = String(e?.message ?? err);
  if (e?.code === 'EAUTH' || e?.responseCode === 535 || e?.authenticationFailed || /AUTHENTICATIONFAILED|authentication failed|Invalid credentials|LOGIN failed/i.test(msg))
    return 'The mail server refused the mailbox password.';
  if (/certificate|self[- ]signed|altnames|CERT_/i.test(msg)) return 'The mail server\'s certificate does not match its name.';
  if (e?.code === 'ETIMEDOUT' || /timed? ?out/i.test(msg)) return 'The mail server did not answer in time.';
  if (e?.code === 'ECONNECTION' || e?.code === 'ESOCKET' || /ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ECONNRESET/.test(msg)) return 'The mail server could not be reached.';
  return 'The mail server did not accept the email.';
}

/* What a message becomes, built once: what goes out is what is filed. */
const composer = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'windows',
  disableFileAccess: true, disableUrlAccess: true });

/* One IMAP sign-in at a time: the host limits connections per mailbox. */
let imapChain: Promise<unknown> = Promise.resolve();
const oneAtATime = <T>(job: () => Promise<T>): Promise<T> => {
  const run = imapChain.then(job, job);
  imapChain = run.catch(() => undefined);
  return run;
};

let knownSent: { key: string; folder: string } | null = null;

const imapClient = (imap: NonNullable<MailboxConfig['imap']>) => {
  const client = new ImapFlow({
    host: imap.host, port: imap.port, secure: imap.secure,
    auth: { user: imap.user, pass: imap.pass },
    logger: false, disableAutoIdle: true,
    connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000
  });
  /* A connection the server drops mid-way is an 'error' event: unheard, it would stop the
     whole server. Heard, the copy is simply not filed (the caller says so). */
  client.on('error', (err: Error) => console.error(`[email] IMAP: ${String(err?.message ?? err).slice(0, 200)}`));
  return client;
};

/** The folder Outlook shows as Sent: the one the server marks so, else by its name. */
async function sentFolderOf(client: ImapFlow, wanted?: string): Promise<string | null> {
  const list = await client.list();
  if (wanted) return (list.find((f) => f.path === wanted) ?? list.find((f) => f.path.toLowerCase() === wanted.toLowerCase()))?.path ?? null;
  const marked = list.filter((f) => f.specialUse === '\\Sent');
  const byServer = marked.find((f) => f.specialUseSource === 'extension') ?? marked[0];
  if (byServer) return byServer.path;
  for (const n of ['sent items', 'sent', 'sent messages', 'inbox.sent items', 'inbox.sent', 'inbox/sent']) {
    const hit = list.find((f) => f.path.toLowerCase() === n || f.name.toLowerCase() === n);
    if (hit) return hit.path;
  }
  return null;
}

export class Mailbox {
  private transport: Transporter;
  constructor(private cfg: MailboxConfig) {
    this.transport = nodemailer.createTransport({
      host: cfg.host, port: cfg.port, secure: cfg.secure,
      ...(cfg.user ? { auth: { user: cfg.user, pass: cfg.pass ?? '' } } : {}),
      disableFileAccess: true, disableUrlAccess: true,
      /* A driver is waiting at the door: an answer inside half a minute. */
      connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000
    });
  }

  get sentCopies() { return !!this.cfg.imap; }

  /** Sends, then files the same message in Sent (`copy`, which nobody waits on). */
  async send(to: string, subject: string, text: string): Promise<{ ok: true; messageId: string; copy: Promise<CopyResult> } | { ok: false; error: string }> {
    const built = await composer.sendMail({
      from: this.cfg.from, to, subject: subject.replace(/[\r\n]+/g, ' '), text,
      ...(this.cfg.replyTo ? { replyTo: this.cfg.replyTo } : {})
    });
    const raw = built.message as Buffer;
    try {
      await this.transport.sendMail({ envelope: { from: addressIn(this.cfg.from), to: [to] }, raw });
    } catch (err) {
      return { ok: false, error: String((err as Error)?.message ?? err) };
    }
    return { ok: true, messageId: built.messageId, copy: this.fileCopy(raw) };
  }

  private fileCopy(raw: Buffer): Promise<CopyResult> {
    const imap = this.cfg.imap;
    if (!imap) return Promise.resolve({ filed: false, why: 'Copies are off.' });
    return oneAtATime(async () => {
      const client = imapClient(imap);
      try {
        await client.connect();
        const key = [imap.host, imap.user, imap.folder ?? ''].join('|');
        const folder = knownSent?.key === key ? knownSent.folder : await sentFolderOf(client, imap.folder);
        if (!folder) return { filed: false as const, why: imap.folder ? `There is no folder "${imap.folder}".` : 'The mailbox has no Sent folder.' };
        knownSent = { key, folder };
        await client.append(folder, raw, ['\\Seen'], new Date());
        return { filed: true as const, folder };
      } catch (err) {
        knownSent = null;
        console.error(`[email] the copy for Sent was not filed: ${String((err as Error)?.message ?? err).slice(0, 200)}`);
        return { filed: false as const, why: mailProblem(err) };
      } finally {
        await client.logout().catch(() => client.close());
      }
    });
  }

  /** Signs in to both servers, sending nothing. */
  async check(): Promise<{ smtp: { ok: boolean; error?: string }; imap: { ok: boolean; folder?: string; error?: string } | null }> {
    let smtp: { ok: boolean; error?: string };
    try { await this.transport.verify(); smtp = { ok: true }; }
    catch (err) { smtp = { ok: false, error: String((err as Error)?.message ?? err) }; }
    const imap = this.cfg.imap;
    if (!imap) return { smtp, imap: null };
    const imapResult = await oneAtATime(async () => {
      const client = imapClient(imap);
      try {
        await client.connect();
        const folder = await sentFolderOf(client, imap.folder);
        if (folder) knownSent = { key: [imap.host, imap.user, imap.folder ?? ''].join('|'), folder };
        return folder ? { ok: true, folder } : { ok: false, error: imap.folder ? `There is no folder "${imap.folder}".` : 'The mailbox has no Sent folder.' };
      } catch (err) {
        return { ok: false, error: mailProblem(err) };
      } finally {
        await client.logout().catch(() => client.close());
      }
    });
    return { smtp, imap: imapResult };
  }
}
