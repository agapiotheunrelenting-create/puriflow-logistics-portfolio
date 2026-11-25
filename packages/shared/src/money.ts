/* Ops v218.2.1 (the owner, 15 November: "R50.00, as Zoho"): every amount and count written one way, whatever the
   phone's language — a comma between thousands, a point before the decimals (R1,234.50; 1,250 km). The same rule as
   Ops (api/src/lib/money.ts and PuriflowOps.jsx numText): the phone's own South African format wrote "R1 234,50". */

/** A number with a comma between thousands; `minFrac`…`maxFrac` decimals (trailing zeros past `minFrac` dropped). */
export function numText(v: unknown, minFrac = 0, maxFrac = Math.max(minFrac, 3)): string {
  const n = typeof v === 'number' ? v : Number.parseFloat(String(v ?? '').replace(/[^\d.-]/g, ''));
  const x = Number.isFinite(n) ? n : 0;
  let s = Math.abs(x).toFixed(maxFrac);
  if (maxFrac > minFrac) s = s.replace(new RegExp(`(\\.\\d{${minFrac}}\\d*?)0+$`), '$1').replace(/\.$/, '');
  const [w, f] = s.split('.') as [string, string | undefined];
  return (x < 0 && Number(s) !== 0 ? '-' : '') + w.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (f ? `.${f}` : '');
}

/** Rands to the cent: R1,234.50. */
export const randText = (n: unknown): string => `R${numText(n, 2, 2)}`;

/** A whole count: 1,250. */
export const countText = (n: unknown): string => numText(Math.round(Number(n) || 0), 0, 0);

/** A number typed on the phone, read as it is meant whatever the keyboard (Ops v219.2, Stage C v218.2.5 N1): the way
 *  Ops writes it ("1,234.50", "R1,234.50", "1,234"), and the phone's own South African keyboard, whose decimal key is
 *  a comma ("1234,50", "45,5", "R1 234,50"). A comma before exactly three digits, alone or in groups, is between
 *  thousands ("1,234" is 1234); with both marks, the later one is the decimal. Anything else ("1,234,5", "1.2.3",
 *  "12a") is NaN: asked again, never read a thousand times out. */
export function readNum(v: unknown): number {
  let s = String(v ?? '').trim().replace(/^R\s*/i, '').replace(/[\s ]/g, '');
  const neg = s.startsWith('-');
  if (neg) s = s.slice(1);
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return NaN;
  const comma = s.lastIndexOf(','), dot = s.lastIndexOf('.');
  let plain: string;
  if (comma >= 0 && dot >= 0) {
    const [dec, sep] = comma > dot ? [',', '.'] : ['.', ','];
    const parts = s.split(dec);
    if (parts.length !== 2 || !/^\d+$/.test(parts[1]!)) return NaN;
    if (!new RegExp(`^\\d{1,3}(\\${sep}\\d{3})+$`).test(parts[0]!)) return NaN;
    plain = `${parts[0]!.split(sep).join('')}.${parts[1]}`;
  } else if (comma >= 0) {
    if (/^\d{1,3}(,\d{3})+$/.test(s)) plain = s.replace(/,/g, '');
    else if (/^\d*,\d+$/.test(s)) plain = s.replace(',', '.');
    else return NaN;
  } else if (dot >= 0) {
    if (/^\d*\.\d+$/.test(s)) plain = s;
    else if (/^\d{1,3}(\.\d{3}){2,}$/.test(s)) plain = s.replace(/\./g, '');
    else return NaN;
  } else plain = s;
  const n = Number(plain);
  return Number.isFinite(n) ? (neg ? -n : n) : NaN;
}
