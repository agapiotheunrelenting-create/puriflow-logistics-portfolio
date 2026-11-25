import type { DispenserAnswer, DispenserAnswerValue, DispenserCheckDef } from '@puriflow/shared';
import { dispenserChecksProblem, dispenserFailed } from '@puriflow/shared';

/**
 * v219.8 (SB218-O5, Ops): a dispenser service at the customer. The office sends the checklist with the job — its keys,
 * its labels and the words the customer signs — so nothing here is worded by the phone. Each check is answered Pass, Fail
 * or Not applicable, with a note on a Fail; every answer is saved the moment it is made, as the parts ticks are.
 */
const CHOICES: { value: DispenserAnswerValue; label: string }[] = [
  { value: 'pass', label: 'Pass' },
  { value: 'fail', label: 'Fail' },
  { value: 'na', label: 'N/A' }
];

export function DispenserChecksCard({ def, answers, onChange, readOnly = false }: {
  def: DispenserCheckDef;
  answers: DispenserAnswer[];
  onChange?: (next: DispenserAnswer[], settled: boolean) => void;
  readOnly?: boolean;
}) {
  const by = new Map(answers.map((a) => [a.key, a]));
  const done = def.checks.filter((c) => by.get(c.key)?.answer).length;
  const set = (key: string, patch: Partial<DispenserAnswer>, settled: boolean) => {
    const was = by.get(key) ?? { key, answer: undefined as unknown as DispenserAnswerValue, note: '' };
    const next = { ...was, ...patch, key };
    if (next.answer !== 'fail') next.note = '';
    onChange?.([...def.checks.map((c) => (c.key === key ? next : by.get(c.key))).filter((a): a is DispenserAnswer => !!a && !!a.answer)], settled);
  };
  return (
    <div className="card stack--sm" data-testid="dispenser-checks">
      <div className="row row--between" style={{ alignItems: 'baseline' }}>
        <div className="kicker">Checks · {def.item}</div>
        <span className={`chip ${done === def.checks.length ? 'chip--completed' : done ? 'chip--inprogress' : 'chip--pending'}`} data-testid="dispenser-checks-count">
          {done} of {def.checks.length}
        </span>
      </div>
      {def.checks.map((c) => {
        const a = by.get(c.key);
        return (
          <div key={c.key} data-testid="dispenser-check" data-key={c.key} data-answer={a?.answer ?? ''}
            style={{ borderTop: '1px solid var(--pf-border)', paddingTop: 10, display: 'grid', gap: 8 }}>
            <div style={{ font: '600 14.5px/1.35 Inter', color: 'var(--pf-ink)' }}>{c.label}</div>
            <div role="group" aria-label={c.label} style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
              {CHOICES.map((ch) => {
                const on = a?.answer === ch.value;
                const tone = ch.value === 'fail' ? 'var(--pf-red-ink)' : ch.value === 'pass' ? 'var(--pf-green-ink, var(--pf-brand))' : 'var(--pf-ink-2, var(--pf-ink))';
                return (
                  <button key={ch.value} type="button" className="btn" disabled={readOnly} aria-pressed={on}
                    data-testid={`dispenser-check-${ch.value}`}
                    onClick={() => set(c.key, { answer: ch.value }, ch.value !== 'fail' || !!a?.note)}
                    style={{ minHeight: 44, width: '100%', font: '600 14px Inter', borderRadius: 8,
                      border: `1.5px solid ${on ? tone : 'var(--pf-border-strong)'}`,
                      background: on ? 'var(--pf-inset)' : 'var(--pf-surface)', color: on ? tone : 'var(--pf-ink)' }}>
                    {ch.label}
                  </button>
                );
              })}
            </div>
            {a?.answer === 'fail' && (
              <textarea className="input" rows={2} maxLength={300} disabled={readOnly} data-testid="dispenser-check-note"
                placeholder="What is wrong" aria-label={`What is wrong: ${c.label}`} value={a.note}
                onChange={(e) => set(c.key, { note: e.target.value }, false)}
                onBlur={(e) => set(c.key, { note: e.target.value.trim() }, true)}
                style={{ borderColor: a.note.trim() ? undefined : 'var(--pf-red-line)' }} />
            )}
          </div>
        );
      })}
    </div>
  );
}

/** The hand-back, above the customer's signature: what failed, and the words they sign (the office's own). */
export function DispenserHandBack({ def, answers, told, onTold, readOnly = false }: {
  def: DispenserCheckDef;
  answers: DispenserAnswer[];
  told: boolean;
  onTold: (v: boolean) => void;
  readOnly?: boolean;
}) {
  const failed = dispenserFailed(def, answers);
  const problem = dispenserChecksProblem(def, answers);
  return (
    <div className="card stack--sm" data-testid="dispenser-handback"
      style={{ borderColor: failed.length ? 'var(--pf-red-line)' : undefined }}>
      <div className="kicker">Hand-back</div>
      {problem && <div style={{ font: '500 13.5px/1.45 Inter', color: 'var(--pf-amber-ink)' }} data-testid="dispenser-handback-problem">{problem}</div>}
      {failed.length > 0 && (
        <ul style={{ margin: 0, paddingLeft: 18, font: '500 14px/1.5 Inter', color: 'var(--pf-red-ink)' }} data-testid="dispenser-handback-failed">
          {failed.map((f) => <li key={f.key}>{f.label}{f.note ? `: ${f.note}` : ''}</li>)}
        </ul>
      )}
      <div data-testid="dispenser-statement" style={{ font: '500 15px/1.5 Inter', color: 'var(--pf-ink)' }}>
        {failed.length ? def.statements.fail : def.statements.pass}
      </div>
      {failed.length > 0 && (
        <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer', font: '500 14px/1.4 Inter', minHeight: 44 }}>
          <input type="checkbox" checked={told} disabled={readOnly} data-testid="dispenser-told" onChange={(e) => onTold(e.target.checked)}
            style={{ width: 24, height: 24, marginTop: 1, flexShrink: 0 }} />
          <span>I was told what failed.</span>
        </label>
      )}
    </div>
  );
}
