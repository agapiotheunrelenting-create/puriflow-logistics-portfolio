import type { OrderPayment } from './types.js';
export { randText } from './money.js';

/**
 * Release 13 (the owner, 12 November: "when the drivers want to see how much the customer has to pay, there isn't like a
 * dedicated table, or the invoice number and the amount is so small and hidden"): what the phone shows as To pay.
 *
 * The office sends it with the order (Ops v216.11.1: the invoice read as its Invoices list reads it). An order sent
 * before that carries only the office's own words in its notes, written when the order was made from the invoice —
 * "To collect R1250.00 (INV-001234)", "Paid (INV-001234)", "On account: nothing to collect" — and those are read
 * instead, as `fromNotes`, until the office sends the order again. Null when neither says anything.
 */
export interface ToPay extends OrderPayment { fromNotes: boolean }

/* The office writes R1,250.00 (Ops v218.2.1; R1250.00 before it). A person typing the words may put a space (a
   non-breaking one too) between the thousands. Stage C (v218.2.5, B1): a comma or a space is read only between
   thousands, three digits after it, and the cents only after a full stop; "R1 050,00" or "R50,00" is left unread (a
   decimal comma would otherwise read a hundred times the amount). */
const AMOUNT = String.raw`\d{1,3}(?:[,\s]\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?`;
const DUE = new RegExp(String.raw`To collect R\s?(${AMOUNT})\s*\(([^)]+)\)`);
const money = (s: string) => Number(s.replace(/[\s,]/g, ''));
export function toPayOf(order: { payment?: OrderPayment | null; notes?: string | null }): ToPay | null {
  const p = order.payment;
  if (p && typeof p.invoice === 'string' && Number.isFinite(p.due)) return { ...p, fromNotes: false };
  /* Stage C (S1): null is the office saying there is no invoice to collect on — none linked, or it was voided. The notes
     written when the order was made may still say "To collect …"; they no longer count. Only an order the office has not
     sent since this release (no payment at all) is read from its notes. */
  if (p !== undefined) return null;
  const notes = String(order.notes ?? '');
  const from = /\bFrom ([A-Z]{2,5}-?[\w-]+)/.exec(notes)?.[1] ?? null;
  const due = DUE.exec(notes);
  if (due) {
    const amount = money(due[1]!);
    if (Number.isFinite(amount)) return { invoice: due[2]!.trim(), due: amount, total: amount, state: amount > 0.004 ? 'due' : 'paid', fromNotes: true };
  }
  const paid = /\bPaid \(([^)]+)\)/.exec(notes);
  if (paid) return { invoice: paid[1]!.trim(), due: 0, total: 0, state: 'paid', fromNotes: true };
  if (/On account: nothing to collect/.test(notes) && from) return { invoice: from, due: 0, total: 0, state: 'account', fromNotes: true };
  return null;
}

/* The office's own payment words, one part of its notes each ("From INV-1 · To collect R1250.00 (INV-1) · 2 × …"). */
const PAY_PART = new RegExp(String.raw`^(?:To collect R\s?(?:${AMOUNT})\s*\([^)]+\)|Paid \([^)]+\)|On account: nothing to collect)$`);
/** The notes as the phone shows them. Once the office sends what is left to pay (To pay, or null for nothing), the words it
 *  wrote about payment when the order was made are out of date — "To collect R862.00" under a To pay that says Paid —
 *  so they are left out; everything else in the notes stays as written. An order the office has not sent since this
 *  release keeps its notes whole: they are where its To pay is read. */
export function notesShown(order: { payment?: OrderPayment | null; notes?: string | null }): string {
  const notes = String(order.notes ?? '');
  if (order.payment === undefined || !notes) return notes;
  return notes.split(' · ').filter((part) => !PAY_PART.test(part.trim())).join(' · ').trim();
}

