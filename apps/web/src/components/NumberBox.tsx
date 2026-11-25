import { useState } from 'react';

/** A number box that lets "1." be typed: what is shown is what was typed, the notebook keeps the number. */
export function NumberBox({ value, onChange, label, disabled, testid }: { value: number | null | undefined; onChange: (v: number | null) => void; label: string; disabled: boolean; testid?: string }) {
  const [raw, setRaw] = useState(value == null ? '' : String(value));
  /* The notebook changed from outside (the other phone's copy taken, a reload): the box shows what it keeps now, in this
     same render. Caught up in an effect instead, the old number stayed on screen for a moment, and a digit typed then
     was lost (it matched what the box already showed, so no change was seen; then the box emptied). */
  const [seen, setSeen] = useState<number | null>(value ?? null);
  if ((value ?? null) !== seen) {
    setSeen(value ?? null);
    const n = raw.trim() === '' ? null : Number(raw.replace(',', '.'));
    if ((value ?? null) !== (Number.isFinite(n as number) ? n : null)) setRaw(value == null ? '' : String(value));
  }
  return (
    <input className="input" inputMode="decimal" aria-label={label} value={raw} disabled={disabled} data-testid={testid}
      onChange={(e) => {
        const t = e.target.value.replace(/[^0-9.,]/g, '');
        setRaw(t);
        const n = t.trim() === '' ? null : Number(t.replace(',', '.'));
        onChange(n != null && Number.isFinite(n) ? n : null);
      }} />
  );
}

