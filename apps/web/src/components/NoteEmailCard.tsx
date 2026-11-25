import { useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import type { EmailTarget, EmailTo } from '../api/endpoints';

/**
 * The delivery note (or job card) card on a summary screen, with the
 * email beside it.
 *
 * The office, 1 October: "when orders are dispatched and we want to email
 * the delivery note, the customer's email must load automatically in the
 * Driver App." Puriflow Ops sends the customer's email with every
 * dispatch; the server tells this screen whether one is on file, and
 * shows it in part ("th••••@gmail.com") — drivers and technicians are
 * not given customers' contact details whole. One tap sends it there;
 * "Another address" is for the customer who wants it elsewhere.
 *
 * When the live service has no mail server set, the card says so instead
 * of offering a button that would pretend (it once said "Email sent"
 * while nothing went).
 */
export function NoteEmailCard(props: {
  title: string;
  /** The note itself, when there is one to open. */
  openLabel?: string;
  onOpen?: () => void;
  /** A line under the title (the in-progress job card says what this is for). */
  intro?: string;
  /** Set when sending is impossible right now (no signal): said instead of the buttons. */
  blockedNote?: string | null;
  noun: string;
  emailLabel: string;
  customerName: string;
  target: EmailTarget | null | undefined;
  alreadySentTo: string | null;
  send: (to: EmailTo) => Promise<{ sentTo?: string | null }>;
  /** v134: asks the server again while the note is going by itself. */
  onRecheck?: () => Promise<unknown>;
}) {
  const { target, noun } = props;
  const [sentTo, setSentTo] = useState<string | null>(props.alreadySentTo);
  const [typing, setTyping] = useState(false);
  const [addr, setAddr] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => setSentTo(props.alreadySentTo), [props.alreadySentTo]);

  /* v134: the office has it go by itself (Puriflow Ops → Settings → Email). While it goes, the
     buttons wait; the screen asks again until it is sent, for about half a minute. */
  const autoSending = !sentTo && target?.auto === 'sending';
  const { onRecheck } = props;
  useEffect(() => {
    if (!autoSending || !onRecheck) return;
    let stopped = false;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      if (stopped || tries++ >= 10) return;
      onRecheck().catch(() => undefined).finally(() => { if (!stopped) timer = setTimeout(tick, 3000); });
    };
    timer = setTimeout(tick, 2500);
    return () => { stopped = true; clearTimeout(timer); };
  }, [autoSending, onRecheck]);

  /* An older server, or the phone's copy from before this build, says
     nothing: let the server answer when the driver presses Send. */
  const ready = target?.ready !== false;
  const onFile = !!(target?.onFile && target.shown);
  const typedOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr.trim());

  async function go(to: EmailTo) {
    setBusy(true);
    setErr('');
    try {
      const r = await props.send(to);
      setSentTo(r.sentTo ?? ('address' in to ? to.address : target?.shown ?? 'the customer'));
      setTyping(false);
      setAddr('');
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Could not send the email. Check the signal and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card stack--sm" data-testid="note-email">
      <div className="row row--between" style={{ alignItems: 'baseline' }}>
        <div className="kicker">{props.title}</div>
        <span data-testid="note-email-status" className={`chip ${sentTo ? 'chip--completed' : 'chip--pending'}`}>{sentTo ? 'Email sent' : autoSending ? 'Sending…' : 'Not sent'}</span>
      </div>
      {props.intro && <div className="muted-text">{props.intro}</div>}
      {props.onOpen && <button className="btn btn-primary" onClick={props.onOpen}>{props.openLabel}</button>}
      {sentTo && <div className="muted-text" data-testid="note-email-sent-to">Sent to {sentTo}.</div>}

      {!sentTo && target?.auto === 'failed' && (
        <div role="alert" data-testid="note-email-auto-failed" style={{ color: 'var(--pf-red-ink)', font: '500 12px Inter' }}>It did not go by itself. Send it below.</div>
      )}

      {autoSending ? (
        <div className="muted-text" data-testid="note-email-auto">Emailing {target!.shown ?? 'the customer'}…</div>
      ) : props.blockedNote ? (
        <div className="muted-text" data-testid="note-email-blocked">{props.blockedNote}</div>
      ) : !ready ? (
        <div role="status" data-testid="note-email-off"
          style={{ borderLeft: '3px solid var(--pf-amber-line)', background: 'var(--pf-amber-bg)', padding: '10px 12px', borderRadius: 6 }}>
          <div style={{ font: '600 13px Inter', color: 'var(--pf-ink)' }}>Emailing is not switched on yet</div>
          <div className="muted-text" style={{ marginTop: 3 }}>
            Nothing can be emailed from the phone for now. Show the customer the {noun} on the screen; the signed copy is kept on the order.
          </div>
        </div>
      ) : onFile && !typing ? (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn-outline-brand btn" data-testid="note-email-on-file" style={{ flex: '1 1 220px' }}
            disabled={busy} onClick={() => go({ toCustomer: true })}>
            {busy ? 'Sending…' : `${sentTo ? 'Send again to' : 'Email to'} ${target!.shown}`}
          </button>
          <button className="btn btn-ghost" data-testid="note-email-other" disabled={busy} onClick={() => { setTyping(true); setErr(''); }}>
            Another address
          </button>
        </div>
      ) : !typing ? (
        <button className="btn-outline-brand btn" data-testid="note-email-open" style={{ width: '100%' }} onClick={() => setTyping(true)}>
          {props.emailLabel}
        </button>
      ) : (
        <div data-testid="note-email-panel" style={{ borderTop: '1px solid var(--pf-border)', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="muted-text">
            {onFile
              ? `Type the address to send the ${noun} to.`
              : `There is no email on file for ${props.customerName}. Type one here, and ask the office to add it in Puriflow Ops for next time.`}
          </div>
          <input className="input" type="email" inputMode="email" autoComplete="email" aria-label="Email address"
            placeholder="name@company.co.za" value={addr} onChange={(e) => setAddr(e.target.value)} />
          <button className="btn btn-primary" data-testid="note-email-send" disabled={busy || !typedOk} onClick={() => go({ address: addr.trim() })}>
            {busy ? 'Sending…' : `Send ${noun}`}
          </button>
          {onFile && (
            <button className="btn btn-ghost" onClick={() => { setTyping(false); setErr(''); }}>Use the email on file ({target!.shown})</button>
          )}
        </div>
      )}
      {err && <div role="alert" data-testid="note-email-error" style={{ color: 'var(--pf-red-ink)', font: '500 12px Inter' }}>{err}</div>}
    </div>
  );
}
