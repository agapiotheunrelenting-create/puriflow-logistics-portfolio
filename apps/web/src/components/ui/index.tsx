import { cloneElement, isValidElement, useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactElement, type ReactNode } from 'react';

/* ── L1 (V10.1 §6): the shared components ─────────────────────────────
   One look for every login, on the tokens in styles/theme.css (light and dark designed apart). Research: larger touch
   targets for field conditions (Dynamics 365 Field Service, Salesforce mobile: 48 px here), status by words and a mark,
   never colour alone (Dynamics 365), labels above fields (Salesforce), a visible sync state (Dynamics 365 offline).
   docs/v10/L1-research-note.md. The board of them all: /mgmt/design. */

type Kind = 'primary' | 'secondary' | 'quiet' | 'danger';
export function Button({ kind = 'primary', block, small, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: Kind; block?: boolean; small?: boolean }) {
  return <button {...rest} className={`pf-btn pf-btn--${kind}${block ? ' pf-btn--block' : ''}${small ? ' pf-btn--sm' : ''} ${className}`.trim()} />;
}

export function Card({ kicker, title, end, children, testId }: { kicker?: string; title?: ReactNode; end?: ReactNode; children?: ReactNode; testId?: string }) {
  return (
    <section className="pf-card" data-testid={testId}>
      {(kicker || title || end) && (
        <div className="pf-card__head">
          <div>{kicker && <div className="pf-card__kicker">{kicker}</div>}{title && <div className="pf-card__title">{title}</div>}</div>
          {end}
        </div>
      )}
      {children}
    </section>
  );
}

export type Tone = 'done' | 'progress' | 'waiting' | 'problem' | 'neutral';
const MARK: Record<Tone, string> = { done: '✓', progress: '●', waiting: '…', problem: '!', neutral: '·' };
/** A state in words with its mark (never colour alone). */
export function StatusChip({ tone, children, mark }: { tone: Tone; children: ReactNode; mark?: string | null }) {
  const m = mark === undefined ? MARK[tone] : mark;
  return <span className={`pf-status pf-status--${tone}`} data-tone={tone}>{m && <span aria-hidden="true">{m}</span>}{children}</span>;
}

export type Sync = { state: 'sent'; at?: string | null } | { state: 'waiting'; count: number } | { state: 'refused'; count: number } | { state: 'offline' };
const hhmm = (iso?: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Johannesburg' }) : '');
/** Where the phone's work stands with the office: one badge for every queue. */
export function SyncBadge({ sync }: { sync: Sync }) {
  if (sync.state === 'sent') return <StatusChip tone="done">{sync.at ? `Sent · ${hhmm(sync.at)}` : 'Sent'}</StatusChip>;
  if (sync.state === 'waiting') return <StatusChip tone="waiting">{sync.count} waiting to send</StatusChip>;
  if (sync.state === 'refused') return <StatusChip tone="problem">{sync.count} refused</StatusChip>;
  return <StatusChip tone="waiting">No signal</StatusChip>;
}

/** A short title; a line only when the next step is not obvious; one action. */
export function EmptyState({ title, line, action }: { title: string; line?: string; action?: ReactNode }) {
  return <div className="pf-empty" data-testid="empty-state"><div className="pf-empty__title">{title}</div>{line && <div className="pf-empty__line">{line}</div>}{action && <div className="pf-empty__action">{action}</div>}</div>;
}

/** A label above its input; a hint only for a format the input needs; the error in words. The input is tied to its
 *  label, hint and error (id, aria-describedby, aria-invalid), so a screen reader reads them with it. */
export function Field({ label, hint, error, children, htmlFor }: { label: string; hint?: string; error?: string; children: ReactNode; htmlFor?: string }) {
  const auto = useId();
  const id = htmlFor ?? `f${auto}`;
  const hintId = `${id}-hint`, errId = `${id}-err`;
  /* The child's own ids and state kept, the field's added (round 2 LOW 4). */
  const own = isValidElement(children) ? (children.props as { id?: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean | 'true' | 'false' }) : {};
  const described = [own['aria-describedby'], hint && !error ? hintId : '', error ? errId : ''].filter(Boolean).join(' ') || undefined;
  const input = isValidElement(children)
    ? cloneElement(children as ReactElement<Record<string, unknown>>, { id: own.id ?? id, 'aria-describedby': described, 'aria-invalid': error ? true : own['aria-invalid'] })
    : children;
  return (
    <div className={`pf-field${error ? ' pf-field--error' : ''}`}>
      <label className="pf-field__label" htmlFor={own.id ?? id}>{label}</label>
      {input}
      {hint && !error && <div className="pf-field__hint" id={hintId}>{hint}</div>}
      {error && <div className="pf-field__error" id={errId} role="alert">{error}</div>}
    </div>
  );
}

/** One line of a list: what, the detail, and its state or up to two actions at the end. */
export function ListRow({ title, meta, end, onClick, testId }: { title: ReactNode; meta?: ReactNode; end?: ReactNode; onClick?: () => void; testId?: string }) {
  /* Spans (a button holds only inline content); laid out as blocks by ui.css. */
  const inner = <><span className="pf-row__main"><span className="pf-row__title">{title}</span>{meta && <span className="pf-row__meta">{meta}</span>}</span>{end && <span className="pf-row__end">{end}</span>}</>;
  return onClick
    ? <button type="button" className="pf-row pf-row--button" onClick={onClick} data-testid={testId}>{inner}</button>
    : <div className="pf-row" data-testid={testId}>{inner}</div>;
}

/** A sheet from the bottom on a phone, a dialog on a computer: focus goes into it, stays in it (Tab), and back to where
 *  it was when it closes; Escape and the background close it; titled by its heading. */
export function Sheet({ open, title, onClose, children, foot }: { open: boolean; title: string; onClose: () => void; children: ReactNode; foot?: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const titleId = `s${useId()}`;
  /* The latest onClose, so a parent's re-render never moves the focus again. */
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    const focusables = () => Array.from(box.current?.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])') ?? [])
      .filter((e) => !e.hasAttribute('disabled'));
    (focusables()[1] ?? focusables()[0] ?? box.current)?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { close.current(); return; }
      if (e.key !== 'Tab') return;
      const f = focusables();
      if (!f.length) return;
      const first = f[0]!, last = f[f.length - 1]!;
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('keydown', key); before?.focus?.(); };
  }, [open]);
  if (!open) return null;
  return (
    <div className="pf-sheet-back" onClick={onClose}>
      <div className="pf-sheet" role="dialog" aria-modal="true" aria-labelledby={titleId} ref={box} tabIndex={-1} onClick={(e) => e.stopPropagation()}>
        <div className="pf-sheet__head"><div className="pf-sheet__title" id={titleId}>{title}</div><Button kind="quiet" small onClick={onClose} aria-label="Close">✕</Button></div>
        {children}
        {foot && <div className="pf-sheet__foot">{foot}</div>}
      </div>
    </div>
  );
}

/** "Still required": what must be done before the next step, done ones ticked. */
export function StepChecklist({ steps, testId }: { steps: { label: string; done: boolean }[]; testId?: string }) {
  return (
    <ul className="pf-steps" data-testid={testId}>
      {steps.map((s) => <li key={s.label} data-done={s.done ? 'true' : 'false'}><span className="pf-steps__mark" aria-hidden="true">{s.done ? '✓' : ''}</span>{s.label}</li>)}
    </ul>
  );
}

/** The screen's actions, kept at the foot (Save, Back, Complete …). */
export function ActionFooter({ children }: { children: ReactNode }) {
  return <div className="pf-foot no-print">{children}</div>;
}
