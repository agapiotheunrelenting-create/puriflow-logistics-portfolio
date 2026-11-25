/**
 * SiteVision — the one drawing of a site evaluation's layout and a photo's marks, as SVG text.
 *
 * Pure: no imports, no server, no browser. The same file is kept in the Driver App (apps/web/src/siteVision/render.ts),
 * and both repositories test it against the same fixtures (tests/fixtures/sitevision/*), so the phone and the office
 * draw the same picture. The office reads it from GET /site-surveys/:id/drawings; the phone draws its editors with it.
 *
 * The owner, 11 November: "the pipes, the tubes, all the graphical data is accurate, realistic, and it's practical".
 *  · A pipe is a tube: as wide as its size (its outside diameter), in the colour of its material, running level and plumb
 *    from a part's outlet to the next part's inlet, with an arrow the way the water runs. Never to scale: its length is
 *    the one written.
 *  · A part is drawn like the thing itself, in proportion to the others, from its published size (PART_SPECS: each figure
 *    with its source). The schematic draws the same parts as flow-diagram symbols, the main run one straight line.
 *  · layoutChecks: what is missing (a size, a length, a part joined to nothing) and what practice asks for, each with the
 *    manual or standard it comes from. Advice only: it never stops a send.
 *
 * Coordinates are fractions of the drawing (0–1), so a layout or a mark reads the same at any size. A length is kept in
 * millimetres with how it was taken (measured or estimated), as the notebook's readings are; an estimate is shown "≈".
 * Never a price.
 */

export const LAYOUT_KINDS = ['tank', 'frp', 'brine', 'dosing', 'bb20', 'cartridge', 'uv', 'pump', 'ro', 'roplant', 'valve', 'nrv', 'gauge', 'bypass', 'drain', 'inlet', 'outlet', 'other', 'label'] as const;
export type LayoutKind = (typeof LAYOUT_KINDS)[number];
export const KIND_WORDS: Record<LayoutKind, string> = {
  tank: 'Tank', frp: 'FRP vessel', brine: 'Brine tank', dosing: 'Dosing pump and tank', bb20: 'BB20 housing', cartridge: 'Cartridge housing', uv: 'UV', pump: 'Pump', ro: 'RO', roplant: 'RO plant',
  valve: 'Valve', nrv: 'Non-return valve', gauge: 'Gauge', bypass: 'Bypass', drain: 'Drain', inlet: 'Inlet', outlet: 'Outlet', other: 'Other equipment', label: 'Label'
};
/* A value read by a name a person may have typed: only the table's own entries, never "constructor" or "__proto__". */
const own = <T>(table: Readonly<Record<string, T>>, key: unknown): T | undefined =>
  (typeof key === 'string' && Object.prototype.hasOwnProperty.call(table, key) ? table[key] : undefined);
export const MARK_KINDS = ['arrow', 'circle', 'label', 'measure'] as const;
export type MarkKind = (typeof MARK_KINDS)[number];
export type How = 'measured' | 'estimated';

/** `spec`: the part's model or size, one of PART_SPECS' keys for its kind (its real size is then written under it).
 *  `media`: what a vessel holds, one of VESSEL_MEDIA's keys (what goes with it follows from that), or the technician's
 *  own words for a media not on the list.
 *  `size`: the part's size in the technician's own words, for one not on the list ("32 × 72 in"): written under it, and
 *  where it reads as width × height the part is drawn in that proportion.
 *  A part of no listed kind is "other": Other equipment, under the name the technician gives it. */
export interface LayoutItem { id: string; kind: LayoutKind; x: number; y: number; label?: string | null; productId?: string | null; spec?: string | null; media?: string | null; size?: string | null; /** it stands outdoors, in the sun and rain */ out?: boolean | null }
export interface Pipe { id: string; from: string; to: string; size?: string | null; type?: string | null; mm?: number | null; how?: How | null;
  /** laid in a trench; its depth of cover in mm where known; how many walls it passes through */ buried?: boolean | null; depth?: number | null; walls?: number | null }
/* Site works and protection (the owner, 12 November: "a sunroof … protective covers or vessel heads … digging, drilling"). */
export const COVER_KINDS = ['roof', 'box', 'jacket', 'valve'] as const;
export type CoverKind = (typeof COVER_KINDS)[number];
export const COVER_WORDS: Record<CoverKind, string> = { roof: 'Roof or shade', box: 'Enclosure', jacket: 'Vessel cover', valve: 'Valve weather cover' };
/** A roof or shade over parts, an enclosure round them, a vessel's own cover, or its control valve's weather cover. `size`:
 *  as the technician wrote it; without one a roof's or an enclosure's is suggested from the parts under it. */
export interface Cover { id: string; kind: CoverKind; over: string[]; label?: string | null; size?: string | null }
export interface Layout { background?: string | null; items: LayoutItem[]; pipes: Pipe[]; covers?: Cover[] }
export interface Mark { id: string; kind: MarkKind; x1: number; y1: number; x2?: number | null; y2?: number | null; r?: number | null; text?: string | null; mm?: number | null; how?: How | null }

const INK = '#123A52';
const PIPE = '#1E7FA8';
const MARK = '#E4572E';
const HALO = '#FFFFFF';
const AMBER = '#C77700';
const QUIET = '#5B7486';
const STEEL = '#D7DEE4';
const STEEL_D = '#8FA0AD';
const CAP = '#263B4A';
const BRASS = '#D9B45A';
const RED = '#C8402A';
const BLUE = '#2A6FB5';
const BLUE_L = '#CFE3F5';
const FONT = 'font-family="Arial, sans-serif"';

export const esc = (s: unknown): string => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
/** One decimal at most, never "-0", so the same figures always give the same text. */
const f = (n: number): string => { const v = Math.round(n * 10) / 10; return (Object.is(v, -0) ? 0 : v).toString(); };
const clamp01 = (n: unknown): number => { const v = Number(n); return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0; };

/** A length in words: "320 mm" under a metre, else metres with one or two decimals; an estimate is "≈". */
export function lengthWords(mm: number | null | undefined, how?: How | null): string {
  if (mm === null || mm === undefined || !Number.isFinite(Number(mm)) || Number(mm) <= 0) return '';
  const v = Number(mm);
  const t = v < 1000 ? `${Math.round(v)} mm` : `${(Math.round(v / 10) / 100).toString()} m`;
  return how === 'estimated' ? `≈${t}` : t;
}

/* ── Pipes: the materials, the sizes each is made in, and the standard that says so ── */
export const PIPE_TYPES = ['Copper', 'PVC', 'HDPE', 'Polycop', 'PEX', 'Galvanised', 'PE tubing', 'Multilayer', 'Polyflex'] as const;
export const PIPE_SIZES = ['15 mm', '16 mm', '20 mm', '22 mm', '25 mm', '28 mm', '32 mm', '40 mm', '50 mm', '63 mm', '1/4 in', '3/8 in', '1/2 in', '3/4 in', '1 in'] as const;
const PLASTIC_SIZES = ['20 mm', '25 mm', '32 mm', '40 mm', '50 mm', '63 mm'] as const;
/** The sizes a material is made in (the phone offers these first; another pairing is a check, never refused). A metric
 *  size is the pipe's outside diameter. */
export const PIPE_STANDARD: Record<string, { sizes: readonly string[]; standard: string }> = {
  Copper: { sizes: ['15 mm', '22 mm', '28 mm'], standard: 'EN 1057, SANS 460' },
  PVC: { sizes: PLASTIC_SIZES, standard: 'EN 1452' },
  HDPE: { sizes: PLASTIC_SIZES, standard: 'ISO 4427, EN 12201' },
  PEX: { sizes: ['16 mm', '20 mm', '25 mm', '32 mm'], standard: 'ISO 15875' },
  Multilayer: { sizes: ['16 mm', '20 mm', '25 mm', '32 mm'], standard: '' },
  Galvanised: { sizes: ['1/2 in', '3/4 in', '1 in'], standard: 'EN 10255' },
  'PE tubing': { sizes: ['1/4 in', '3/8 in'], standard: 'tubing, by its outside diameter' }
};
/** The sizes to offer for a material: its own first, then the rest. */
export function pipeSizesFor(type: string | null | undefined): string[] {
  const mine = standardOf(type)?.sizes ?? [];
  return [...mine, ...PIPE_SIZES.filter((s) => !mine.includes(s))];
}
/** A size as the lists write it: "22mm" and "22 MM" are "22 mm". */
const sizeKey = (size: unknown): string => String(size ?? '').trim().toLowerCase().replace(/\s+/g, ' ').replace(/^(\d+(?:\.\d+)?)\s?(mm|in)$/, '$1 $2');
/** A material's own sizes and standard, whatever case it was typed in. */
function standardOf(type: unknown): { name: string; sizes: readonly string[]; standard: string } | null {
  const t = String(type ?? '').trim().toLowerCase();
  const name = t ? Object.keys(PIPE_STANDARD).find((k) => k.toLowerCase() === t) : undefined;
  return name ? { name, ...PIPE_STANDARD[name]! } : null;
}
/* Threaded tube by its thread (EN 10255: ½ in 21.3, ¾ in 26.9, 1 in 33.7 mm outside); tubing by its own outside diameter. */
const INCH_OD: Record<string, number> = { '1/4 in': 6.35, '3/8 in': 9.53, '1/2 in': 21.3, '3/4 in': 26.9, '1 in': 33.7 };
/** A pipe size's outside diameter in mm, or null for a size not understood. */
export function pipeOd(size: string | null | undefined): number | null {
  const s = sizeKey(size);
  if (!s) return null;
  const inch = own(INCH_OD, s);
  if (inch !== undefined) return inch;
  const m = /^(\d+(?:\.\d+)?) ?mm$/.exec(s);
  if (!m) return null;
  const v = Number(m[1]);
  return v > 0 && v <= 400 ? v : null;
}
/** How wide a pipe is drawn: by its outside diameter, on a scale that keeps a 15 mm pipe and a 63 mm pipe both readable. */
export function pipeWidth(size: string | null | undefined): number {
  const od = pipeOd(size);
  return od === null ? 6 : Math.round(Math.min(16, Math.max(4.5, 3.5 + od * 0.2)) * 10) / 10;
}
interface Look { body: string; edge: string; stripe?: string; braid?: boolean }
/* Each material in its own colour: copper; PVC the blue of pressure pipe (the owner's photos of 12 November: SANS 966
   PVC-U); black polyethylene (HDPE with the blue stripe of water pipe); white PEX; galvanised steel; pale blue tubing;
   cream multilayer with its aluminium; braided flexible hose. */
const LOOKS: Record<string, Look> = {
  copper: { body: '#C97B4A', edge: '#7A4322' },
  pvc: { body: '#3C8FE0', edge: '#1B5596' },
  hdpe: { body: '#2B3238', edge: '#0E1215', stripe: '#3D8FD1' },
  polycop: { body: '#474E54', edge: '#15191C' },
  pex: { body: '#F4F6F8', edge: '#8A97A1' },
  galvanised: { body: '#98A4AD', edge: '#55616A' },
  'pe tubing': { body: '#BFE3F7', edge: '#4E93BC' },
  multilayer: { body: '#F3EBD3', edge: '#8B7F5E', stripe: '#B9BEC3' },
  polyflex: { body: '#D3D9DE', edge: '#66727B', braid: true }
};
const NO_LOOK: Look = { body: PIPE, edge: '#0F4F6B' };
const lookOf = (type: string | null | undefined): Look => own(LOOKS, String(type ?? '').trim().toLowerCase()) ?? NO_LOOK;
/** A pipe along a path: a dark edge, the material's body, and a light line (or its stripe) down the middle. */
function tube(d: string, w: number, look: Look): string {
  const base = 'fill="none" stroke-linejoin="round"';
  return `<path d="${d}" ${base} stroke="${look.edge}" stroke-width="${f(w + 2.4)}"/>`
    + `<path d="${d}" ${base} stroke="${look.body}" stroke-width="${f(w)}"/>`
    + (look.braid ? `<path d="${d}" fill="none" stroke="${look.edge}" stroke-width="${f(Math.max(1.2, w * 0.5))}" stroke-dasharray="2 3" opacity="0.55"/>`
      : look.stripe ? `<path d="${d}" ${base} stroke="${look.stripe}" stroke-width="${f(Math.max(1.2, w * 0.22))}"/>`
        : `<path d="${d}" ${base} stroke="#FFFFFF" stroke-width="${f(Math.max(1, w * 0.26))}" opacity="0.4"/>`);
}

/* ── The parts' sizes, each from a published source or from the Ops price book ── */
/** An RO plant as it comes, pre-made: how many membrane vessels and their size code (the price book's own words:
 *  "4 x 4040"), whether in a cabinet or on a frame, and what it needs on site. */
export interface Plant { lph: number; /** its output as its line gives it, when in US gallons a day */ gpd?: number; /** membrane vessels; 0 where the price book gives no count */ n: number; /** a vessel's size code: diameter in tenths of an inch, then length in inches */ code: string; form: 'cabinet' | 'frame'; phase3?: boolean; sea?: boolean }
export interface PartSpec { key: string; kind: LayoutKind; words: string; /** mm, across */ w: number; /** mm, tall (a UV: along) */ h: number; /** its size as written under it ('' when no figure is on file) */ size: string; ports?: string; source: string;
  /** A pressure tank: one connection, on top (the line tees down to it). */ shape?: 'pressure';
  /** Housings side by side on one bracket (2 or 3), with a UV across the top. */ row?: number; uv?: boolean;
  plant?: Plant; /** the Ops price book's code(s) for it */ codes?: readonly string[]; /** its name in a list to choose from (the price book's own), where `words` alone would not tell two apart */ list?: string }
/** 1372 → "1 372". */
const mmw = (n: number): string => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
/* The 13 vessel sizes of the Ops price book. A size code is the diameter and the height in inches ("1054": 10 × 54 in). */
const FRP_SIZES: readonly (readonly [number, number])[] = [[6, 10], [8, 44], [10, 35], [10, 54], [13, 54], [14, 65], [16, 65], [18, 65], [21, 62], [21, 69], [24, 72], [30, 72], [36, 72]];
/* A maker's own figures where the sheet is on file; every other size by its code alone, and written so. */
const FRP_SHEET: Readonly<Record<string, readonly [w: number, h: number, size: string, source: string]>> = {
  '844': [210, 1130, 'about Ø210 × 1 130 mm', 'Pentair Structural Poly Glass sheet 40845 (height); the 8 in class diameter from its EU sheet'],
  '1054': [257, 1383, 'Ø257 × 1 383 mm', 'Pentair Structural Poly Glass sheet 40845 (height); diameter from its EU sheet'],
  '1354': [335, 1380, 'Ø335 × 1 380 mm', 'Pentair Structural Poly Glass sheet 40845 (height); diameter from its EU sheet']
};
const frpSpec = ([d, h]: readonly [number, number]): PartSpec => {
  const sheet = own(FRP_SHEET, `${d}${h}`);
  return { key: `frp-${String(d).padStart(2, '0')}${h}`, kind: 'frp', words: `${d}${h} vessel (${d} × ${h} in)`, w: sheet?.[0] ?? Math.round(d * 25.4), h: sheet?.[1] ?? Math.round(h * 25.4),
    size: sheet?.[2] ?? `${d} × ${h} in nominal`, ports: d <= 13 ? '2½ in top opening' : d <= 16 ? '2½ in or 4 in top opening' : d >= 36 ? '4 in top and bottom openings' : '4 in top opening',
    source: sheet?.[3] ?? 'Ops price book, FRP vessels: the size code is the diameter and the height in inches (nominal: the maker\'s sheet for this size is not on file)' };
};
/* A brine tank and a dosing tank are in the price book by their volume only: drawn in proportion to it, no size written. */
const brineSpec = (L: number): PartSpec => { const d = Math.round(Math.cbrt(2 * L / 1000 / Math.PI) * 1000); return { key: `brine-${L}`, kind: 'brine', words: `Brine tank ${L} L`, w: d, h: 2 * d, size: `${L} L`,
  source: `Ops price book, BRINE-${L}L: by its volume (the maker's measurements are not on file)`, codes: [L === 300 ? 'BRINE-300L-ALT' : `BRINE-${L}L`] }; };
const doseSpec = (L: number): PartSpec => { const d = Math.round(Math.cbrt(4 * L / 1000 / (1.4 * Math.PI)) * 1000); return { key: `dose-${L}`, kind: 'dosing', words: `Dosing pump on a ${L} L tank`, w: d, h: Math.round(1.4 * d), size: `${L} L tank`,
  source: `Ops price book, DOSE-TANK-WHT-${L}L with a chemical dosing pump: by its volume (the maker's measurements are not on file)`, codes: [`DOSE-TANK-WHT-${L}L`] }; };
/* The RO plants of the Ops price book, line by line with each line's own code and name ("Commercial & industrial RO
   plants", "Industrial RO systems", "Semi-industrial RO systems"). A plant's output, its membrane vessels and its power
   are read from its own line's name and from nothing else: where the name gives no count, none is drawn or written.
   (A test holds this list to the price book.) Cabinet or frame is from the owner's photographs of 12 November. */
export const PLANT_LINES: readonly (readonly [code: string, name: string])[] = [
  ['CRO-120LPH-4021', '120 LPH RO System (1 x 4021 membrane)'], ['CRO-250LPH-COMM-4040', 'Commercial RO System 250 LPH (1 x 4040)'], ['CRO-250LPH-SIMPLE-4040', '250 LPH Simple RO Unit (1 x 4040)'],
  ['CRO-500LPH-2X4040', 'Commercial RO System 500 LPH (2 x 4040)'], ['CRO-1000LPH-4X4040', '1,000 LPH RO System (4 x 4040)'], ['CRO-2000LPH-8X4040', '2,000 LPH RO System (8 x 4040)'],
  ['CRO-3000LPH-6X4080-3PH', '3,000 LPH RO System (6 x 4080, 3-phase)'], ['CRO-6000LPH-3X8080-3PH', '6,000 LPH RO System (3 x 8080, 3-phase)'],
  ['CRO-SW-60LPH-1X2540', 'Seawater RO — 1 x 2540 (60 LPH)'], ['CRO-SW-120LPH-2X2540', 'Seawater RO — 2 x 2540 (120 LPH)'],
  ['CRO-SW-1000LPH-PREFILT', 'Seawater RO Complete w/ Pre-filtration 1,000 LPH'], ['CRO-SW-6000LPH-PREFILT', 'Seawater RO Complete w/ Pre-filtration 6,000 LPH'],
  ['RO-2000LPH', 'RO System 2000LPH'], ['RO-3000LPH', 'RO System 3000LPH'], ['RO-4000LPH', 'RO System 4000LPH'], ['RO-5000LPH', 'RO System 5000LPH'], ['RO-6000LPH', 'RO System 6000LPH'],
  ['RO-8000LPH', 'RO System 8000LPH'], ['RO-10000LPH', 'RO System 10000LPH'], ['RO-15000LPH', 'RO System 15000LPH'], ['RO-16000LPH', 'RO System 16000LPH'], ['RO-20000LPH', 'RO System 20000LPH'],
  ['RO-25000LPH', 'RO System 25000LPH'],
  ['RO-2000-4040', 'RO System 2000GPD 1x4040'], ['RO-4000-2X4040-CMP', 'RO System 4000GPD 2x4040 Compact'], ['RO-4500-MS-3X4040-CHN', 'RO System 4500GPD Multistage Pump 3x4040 China Compact'],
  ['RO-4500-MS-3X4040-RTK', 'RO System 4500GPD Multistage Pump 3x4040 Rotek Compact'], ['RO-5000-MS-4040-XL', 'RO System 5000GPD Multistage Pump 1x4040 XL'],
  ['RO-8000-MS-4X4040-ECO', 'RO System 8000GPD Multistage Pump 4x4040 ECO Compact'], ['RO-8000-MS-4X4040-RTK', 'RO System 8000GPD Multistage Pump 4x4040 Rotek'],
  ['RO-600-DP-BP-MEM', 'RO System 600GPD Diaphragm Pump (Bulk Pure Membrane)'], ['RO-800-CHT-2.5D', 'RO System 800GPD CHT 2.5D Pump'], ['RO-800-DP-PPGPD', 'RO System 800GPD Diaphragm Pump (PPGPD Membrane)'],
  ['RO-800-DP-VON', 'RO System 800GPD Diaphragm Pump (Vontron Membrane)'], ['RO-1000-SHIMGE-4021', 'RO System 1000GPD Shimge Pump 0.37kw (4021 Membrane)'],
  ['RO-1200-2FAT', 'RO System 1200GPD 2x10" Fat Housings'], ['RO-1000-ITA-ROTARY', 'RO System 1600GPD Italian Rotary Vane Pump & Taiwan Mixer']
];
/** US gallons a day as litres an hour. */
const GPD_LPH = 3.785411784 / 24;
export const plantKey = (code: string): string => `plant-${code.toLowerCase()}`;
const plantSpec = ([code, name]: readonly [string, string]): PartSpec => {
  const num = (t: string): number => Number(t.replace(/[,\s]/g, ''));
  const inL = /(\d[\d,]*)\s*LPH/i.exec(name), inG = inL ? null : /(\d[\d,]*)\s*GPD/i.exec(name);
  const gpd = inG ? num(inG[1]!) : 0, lph = inL ? num(inL[1]!) : Math.round(gpd * GPD_LPH);
  /* "4 x 4040": four vessels of that size. "(4021 Membrane)": the size, no count. */
  const mem = /(\d+)\s*x\s*(\d{4})\b/i.exec(name), one = mem ? null : /\b(\d{4})\s+membrane/i.exec(name);
  const n = mem ? Number(mem[1]) : 0, vessel = mem ? mem[2]! : one ? one[1]! : '';
  const sea = /seawater/i.test(name), phase3 = /3-phase/i.test(name), form: Plant['form'] = sea || lph > 500 ? 'frame' : 'cabinet';
  const long = Number(vessel.slice(2)) >= 80 || (!n && lph >= 3000);
  return { key: plantKey(code), kind: 'roplant', words: `${sea ? 'Seawater RO' : 'RO plant'} ${gpd ? `${mmw(gpd)} GPD` : `${mmw(lph)} L/h`}`, list: name,
    w: form === 'cabinet' ? 600 : long ? 2900 : 1900, h: form === 'cabinet' ? 1500 : long ? 1900 : 1700,
    size: [n ? `${n} × ${vessel}` : vessel ? `${vessel} membrane` : '', gpd ? `about ${mmw(lph)} L/h` : '', phase3 ? 'three-phase' : ''].filter(Boolean).join(' · '),
    source: `Ops price book, ${code} (its frame's measurements are not on file)`, codes: [code],
    plant: { lph, ...(gpd ? { gpd } : {}), n, code: vessel, form, ...(phase3 ? { phase3 } : {}), ...(sea ? { sea } : {}) } };
};
export const PART_SPECS: readonly PartSpec[] = [
  { key: 'tank-1000', kind: 'tank', words: '1 000 L vertical tank', w: 1110, h: 1300, size: 'Ø1 110 × 1 300 mm', ports: '40 mm inlet and outlet', source: 'JoJo 1 000 L vertical tank: product page and specification sheet' },
  { key: 'tank-2400', kind: 'tank', words: '2 400 L vertical tank', w: 1420, h: 1700, size: 'Ø1 420 × 1 700 mm', ports: '40 mm inlet and outlet', source: 'JoJo 2 400 L vertical tank: product page and specification sheet' },
  { key: 'tank-2700', kind: 'tank', words: '2 700 L vertical tank', w: 1420, h: 1860, size: 'Ø1 420 × 1 860 mm', ports: '40 mm inlet and outlet', source: 'JoJo 2 700 L vertical tank: product page and specification sheet' },
  { key: 'tank-5250', kind: 'tank', words: '5 250 L vertical tank', w: 1820, h: 2255, size: 'Ø1 820 × 2 255 mm', ports: '40 mm inlet and outlet', source: 'JoJo 5 250 L vertical tank (once the 5 000 L): product page and specification sheet' },
  { key: 'tank-10000', kind: 'tank', words: '10 000 L vertical tank', w: 2200, h: 3150, size: 'Ø2 200 × 3 150 mm', ports: '40 mm inlet and outlet', source: 'JoJo 10 000 L vertical tank: product page and specification sheet' },
  { key: 'tank-ro-3.2', kind: 'tank', words: 'RO storage tank 3.2 gal', w: 255, h: 365, size: 'about Ø230–280 × 350–380 mm', source: 'Amtrol, Watts and PAE 3.2 gal tank listings', shape: 'pressure' },
  ...FRP_SIZES.map(frpSpec),
  ...[60, 80, 100, 160, 200, 300].map(brineSpec),
  ...[40, 100].map(doseSpec),
  { key: 'bb20', kind: 'bb20', words: 'Big Blue 20 in housing', w: 189, h: 590, size: '189 × 590 mm', ports: '1 in ports', source: 'Pentair Big Blue specification sheet 310053 (no. 150233)' },
  { key: 'bb20x2', kind: 'bb20', words: 'Double Big Blue on its bracket', w: 189, h: 590, size: '', ports: '1 in ports', source: 'Ops price book, WH-DBL-20-BRKT; each housing Pentair sheet 310053', row: 2, codes: ['WH-DBL-20-BRKT'] },
  { key: 'bb20x3', kind: 'bb20', words: 'Triple Big Blue on its bracket', w: 189, h: 590, size: '', ports: '1 in ports', source: 'Ops price book, WH-TRPL-20-BRKT (PP / CTO / PP); each housing Pentair sheet 310053', row: 3, codes: ['WH-TRPL-20-BRKT', 'WH-SYS-STD-PPCTOPP'] },
  { key: 'bb20x3-uv', kind: 'bb20', words: 'Triple Big Blue with its UV', w: 189, h: 590, size: '', ports: '1 in ports', source: 'Ops price book, WH-SYS-UV-PURITECH; the owner\'s photographs of 12 November', row: 3, uv: true, codes: ['WH-SYS-UV-PURITECH'] },
  { key: 'cartridge-10', kind: 'cartridge', words: '10 in housing', w: 130, h: 311, size: '130 × 311 mm', ports: '¾ in ports', source: 'Pentek 10 in Standard housing specification sheet 310051 (no. 150001)' },
  { key: 'uv-vh410', kind: 'uv', words: 'VIQUA VH410', w: 89, h: 596, size: '596 × 89 mm', ports: '¾ in / 1 in port', source: 'VIQUA VH410 specification sheet LIT520329 and manual 520110' },
  ...PLANT_LINES.map(plantSpec).sort((x, y) => Number(!!x.plant!.sea) - Number(!!y.plant!.sea) || x.plant!.lph - y.plant!.lph || x.key.localeCompare(y.key))
];
/* ── What a vessel holds, and what goes with it ── */
/** The media of the price book's vessels. `backwash`: it is rinsed to a drain (a mixed-bed vessel is not: it is exchanged). */
export const VESSEL_MEDIA = [
  { key: 'softener', words: 'Softening resin', part: 'Softener', backwash: true },
  { key: 'dmi65', words: 'DMI-65', part: 'DMI-65 filter', backwash: true },
  { key: 'katalox', words: 'Katalox', part: 'Katalox filter', backwash: true },
  { key: 'calcite', words: 'Calcite', part: 'Calcite filter', backwash: true },
  { key: 'afm', words: 'AFM', part: 'AFM filter', backwash: true },
  { key: 'carbon', words: 'Activated carbon', part: 'Carbon filter', backwash: true },
  { key: 'mixed-bed', words: 'Mixed-bed resin', part: 'Mixed-bed vessel', backwash: false }
] as const;
export type VesselMedia = (typeof VESSEL_MEDIA)[number];
/** A vessel's media, when it names one. */
export const mediaOf = (it: Pick<LayoutItem, 'kind' | 'media'> | null | undefined): VesselMedia | null =>
  (it && it.kind === 'frp' && it.media ? VESSEL_MEDIA.find((m) => m.key === it.media) ?? null : null);
/** The brine tank a softener takes, in litres, by its vessel's size code (the Ops price book's rule; the owner, 9–10
 *  November: 610 → 60 L; 844–1465 → 100 L; 1665–2162 → 160 L; 2169–2472 → 200 L; 3072–3672 → 300 L). */
export const BRINE_FOR: Readonly<Record<string, number>> = { '610': 60, '844': 100, '1035': 100, '1054': 100, '1354': 100, '1465': 100, '1665': 160, '1865': 160, '2162': 160, '2169': 200, '2472': 200, '3072': 300, '3672': 300 };
/** A vessel's size code as the price book writes it ("frp-0844" → "844"). */
export const vesselCode = (spec: string | null | undefined): string | null => /^frp-0?(\d{3,4})$/.exec(String(spec ?? ''))?.[1] ?? null;
/** The brine tank's model for a softener of this vessel. */
export function brineFor(spec: string | null | undefined): string | null {
  const L = own(BRINE_FOR, vesselCode(spec));
  return L ? `brine-${L}` : null;
}
/** The models to offer for a kind of part. */
export const specsFor = (kind: LayoutKind): PartSpec[] => PART_SPECS.filter((s) => s.kind === kind);
/** A part's model, when it names one of its kind's. */
export const specOf = (it: Pick<LayoutItem, 'kind' | 'spec'> | null | undefined): PartSpec | null =>
  (it && it.spec ? PART_SPECS.find((s) => s.key === it.spec && s.kind === it.kind) ?? null : null);

/* Drawn size from real size: the square root keeps a 10 000 L tank and a pressure gauge on one sheet, each still larger
   or smaller than the next as the real ones are. Hence "Not to scale". */
const px = (mm: number): number => Math.max(18, Math.round(2.6 * Math.sqrt(mm)));
/* …its long side so; its short side in the part's own proportion, eased (a slim vessel is drawn slim, as it stands on
   site, and a UV chamber is still wide enough to read). */
const dims = (wmm: number, hmm: number): { w: number; h: number } => {
  const long = px(Math.max(wmm, hmm)), short = Math.max(13, Math.round(long * Math.pow(Math.min(wmm, hmm) / Math.max(wmm, hmm), 0.75)));
  return wmm >= hmm ? { w: long, h: short } : { w: short, h: long };
};
/* A part with no model named is drawn at the size most often fitted (its caption then names no size). */
const USUAL: Partial<Record<LayoutKind, readonly [number, number]>> = { tank: [1420, 1700], frp: [257, 1383], bb20: [189, 590], cartridge: [130, 311], uv: [89, 596], brine: [399, 798], dosing: [450, 630], roplant: [1900, 1700] };
/** A size typed for a part not on the list, as width × height in mm, where it reads so ("32 × 72 in", "Ø813 x 1829 mm",
 *  "0.8 × 1.8 m"; with no unit, inches up to 120 and millimetres above). Anything else is only written, never measured. */
export function typedDims(size: string | null | undefined): readonly [number, number] | null {
  const m = /^\s*(?:Ø\s*)?(\d{1,5}(?:[.,]\d{1,3})?)\s*[x×]\s*(\d{1,5}(?:[.,]\d{1,3})?)\s*(in|inch|inches|"|mm|cm|m)?\s*$/i.exec(String(size ?? ''));
  if (!m) return null;
  const a = Number(m[1]!.replace(',', '.')), b = Number(m[2]!.replace(',', '.')), unit = (m[3] ?? (Math.max(a, b) <= 120 ? 'in' : 'mm')).toLowerCase();
  const k = unit === 'mm' ? 1 : unit === 'cm' ? 10 : unit === 'm' ? 1000 : 25.4;
  const w = Math.round(a * k), h = Math.round(b * k);
  return w >= 20 && h >= 20 && w <= 20000 && h <= 20000 ? [w, h] : null;
}
/* A plant with no model named is drawn as a frame of four vessels. */
const PLANT: Plant = { lph: 0, n: 4, code: '4040', form: 'frame' };
const plantOf = (it: Pick<LayoutItem, 'kind' | 'spec'>): Plant => specOf(it)?.plant ?? PLANT;
/* Housings on one bracket: how many, and whether a UV lies across the top. */
const rowOf = (it: Pick<LayoutItem, 'kind' | 'spec'>): { n: number; uv: boolean } => { const sp = it.kind === 'bb20' ? specOf(it) : null; return { n: sp?.row ?? 1, uv: !!sp?.uv }; };
const UNIT = 3;   /* the gap between housings on a bracket */
const NZ = 8;   /* a nozzle's length: every port sits on its part's box */
type Mode = 'layout' | 'schematic';

function boxOf(it: LayoutItem, mode: Mode, k: number): { w: number; h: number } {
  if (it.kind === 'label') return { w: Math.max(40, String(it.label ?? KIND_WORDS.label).length * 9.5 * k), h: 24 * k };
  if (mode === 'schematic') {
    switch (it.kind) {
      case 'tank': return { w: 56, h: 56 };
      case 'frp': return { w: 32, h: 66 };
      case 'bb20': return { w: 32, h: 48 };
      case 'cartridge': return { w: 26, h: 38 };
      case 'uv': return { w: 56, h: 22 };
      case 'pump': return { w: 34, h: 34 };
      case 'ro': return { w: 50, h: 32 };
      case 'roplant': return { w: 72, h: 44 };
      case 'brine': return { w: 42, h: 40 };
      case 'dosing': return { w: 34, h: 50 };
      case 'valve': case 'nrv': return { w: 30, h: 20 };
      case 'gauge': return { w: 28, h: 42 };
      case 'bypass': return { w: 36, h: 22 };
      case 'drain': return { w: 32, h: 38 };
      default: return { w: 44, h: 26 };
    }
  }
  const s = specOf(it), u = USUAL[it.kind];
  /* Its model's size; else, for a part not on the list, the size typed for it; else the size most often fitted. */
  const mm = s ? [s.w, s.h] as const : (u && it.kind !== 'roplant' ? typedDims(it.size) : null) ?? u;
  const d = mm ? dims(mm[0], mm[1]) : { w: 0, h: 0 };
  switch (it.kind) {
    case 'tank': return s?.shape === 'pressure' ? { w: d.w, h: d.h + 12 } : { w: d.w + 2 * NZ, h: d.h + 5 };
    /* With its control valve on top: 178 mm (Fleck 5600) to 187 mm (Clack WS1) above the vessel, by their sheets. */
    case 'frp': return { w: d.w + 2 * NZ, h: px(mm![1] + 180) };
    case 'bb20': { const r = rowOf(it), unit = d.w + 4; return { w: r.n * unit + (r.n - 1) * UNIT + 2 * NZ, h: d.h + (r.uv ? 16 : 0) }; }
    case 'cartridge': return { w: d.w + 4 + 2 * NZ, h: d.h };
    case 'brine': return { w: d.w + 4, h: d.h + 8 };
    case 'dosing': return { w: d.w + 4, h: d.h + 24 };
    case 'roplant': return { w: d.w + 2 * NZ, h: d.h };
    case 'uv': return { w: d.w + 2 * NZ, h: d.h + 12 };
    case 'pump': return { w: 64, h: 44 };
    case 'ro': return { w: 66, h: 56 };
    case 'valve': return { w: 36, h: 38 };
    case 'nrv': return { w: 36, h: 18 };
    case 'gauge': return { w: 28, h: 42 };
    case 'bypass': return { w: 40, h: 26 };
    case 'drain': return { w: 32, h: 38 };
    case 'other': return { w: 62, h: 46 };
    default: return { w: 46, h: 30 };
  }
}

/* ── Where the water goes in and comes out of each part ── */
type Side = 'l' | 'r' | 't' | 'b';
interface PortAt { x: number; y: number; side: Side }
interface Pt { x: number; y: number }
const OUTWARD: Record<Side, Pt> = { l: { x: -1, y: 0 }, r: { x: 1, y: 0 }, t: { x: 0, y: -1 }, b: { x: 0, y: 1 } };
/** A part's ports from its centre. `m`: 1 with the inlet on the left, −1 turned round; `v`: a gauge's stem down (1) or up. */
function portsOf(it: Pick<LayoutItem, 'kind' | 'spec'>, w: number, h: number, mode: Mode, m: 1 | -1, v: 1 | -1): { in: PortAt; out: PortAt; drain?: PortAt; /** where a softener's brine line leaves its valve */ brine?: PortAt } {
  const kind = it.kind;
  const sin: Side = m === 1 ? 'l' : 'r', sout: Side = m === 1 ? 'r' : 'l';
  const inline = (y: number) => ({ in: { x: -m * w / 2, y, side: sin }, out: { x: m * w / 2, y, side: sout } });
  const one = (p: PortAt) => ({ in: p, out: p });
  if (kind === 'gauge') return one({ x: 0, y: v * h / 2, side: v === 1 ? 'b' : 't' });
  if (kind === 'drain') return one({ x: 0, y: -h / 2, side: 't' });
  if (mode === 'schematic') {
    if (kind === 'frp' || kind === 'ro' || kind === 'roplant') return { ...inline(0), drain: { x: 0, y: h / 2, side: 'b' } };
    /* A brine tank hangs under the line, a dosing set stands over it: each has the one connection. */
    if (kind === 'brine') return one({ x: 0, y: -h / 2, side: 't' });
    if (kind === 'dosing') return one({ x: 0, y: h / 2, side: 'b' });
    return inline(0);
  }
  switch (kind) {
    /* A storage tank fills at the top (its float valve) and draws from the foot; a pressure tank has its one connection on top. */
    case 'tank': return specOf(it)?.shape === 'pressure' ? one({ x: 0, y: -h / 2, side: 't' }) : { in: { x: -m * w / 2, y: -h / 2 + 0.2 * h, side: sin }, out: { x: m * w / 2, y: h / 2 - 0.12 * h, side: sout } };
    /* A vessel's pipework is at its control valve, on top; its drain line leaves the valve too. */
    case 'frp': return { ...inline(-h / 2 + 10), drain: { x: 0, y: -h / 2, side: 't' }, brine: { x: m * (Math.max(22, (w - 2 * NZ) * 0.7) / 2 - 2), y: -h / 2, side: 't' } };
    /* A brine tank's line goes in at its brine well, under the lid; a dosing set's tube leaves the pump on its tank. */
    case 'brine': return one({ x: -m * (w - 4) * 0.25, y: -h / 2, side: 't' });
    case 'dosing': return one({ x: m * (w - 4) * 0.12, y: -h / 2, side: 't' });
    /* A plant as it comes: the feed in low at its cartridge filter, the clean water out at the side, the reject down. */
    case 'roplant': return { in: { x: -m * w / 2, y: h / 2 - 18, side: sin }, out: { x: m * w / 2, y: -h / 2 + 0.35 * h, side: sout }, drain: { x: m * (w / 2 - NZ - 11), y: h / 2, side: 'b' } };
    /* A housing's ports are in its cap; with a UV across the top of the bracket the water leaves at the UV's end. */
    case 'bb20': { const r = rowOf(it); return r.uv ? { in: { x: -m * w / 2, y: -h / 2 + 23, side: sin }, out: { x: m * w / 2, y: -h / 2 + 6, side: sout } } : inline(-h / 2 + 7); }
    case 'cartridge': return inline(-h / 2 + 7);
    /* A UV chamber upright: in at the foot, out at the top. */
    case 'uv': return { in: { x: -m * w / 2, y: h / 2 - 12, side: sin }, out: { x: m * w / 2, y: -h / 2 + 22, side: sout } };
    /* A pump draws in along its shaft and delivers from the top of its casing. */
    case 'pump': return { in: { x: -m * w / 2, y: 0, side: sin }, out: { x: -m * (w / 2 - NZ - 14), y: -h / 2, side: 't' } };
    case 'ro': return { ...inline(0), drain: { x: 0, y: h / 2, side: 'b' } };
    default: return inline(0);
  }
}

/* ── The parts, each drawn centred on 0,0 inside its box ── */
const rect = (x: number, y: number, w: number, h: number, rx: number, fill: string, stroke = INK, sw = 2): string =>
  `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}"${rx ? ` rx="${f(rx)}"` : ''} fill="${fill}"${stroke === 'none' ? '' : ` stroke="${stroke}" stroke-width="${f(sw)}"`}/>`;
const line = (x1: number, y1: number, x2: number, y2: number, c = INK, sw = 2, more = ''): string =>
  `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="${c}" stroke-width="${f(sw)}" stroke-linecap="round"${more}/>`;
const circ = (cx: number, cy: number, r: number, fill: string, stroke = INK, sw = 2): string =>
  `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}" fill="${fill}"${stroke === 'none' ? '' : ` stroke="${stroke}" stroke-width="${f(sw)}"`}/>`;
const path = (d: string, fill: string, stroke = INK, sw = 2): string => `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${f(sw)}" stroke-linejoin="round" stroke-linecap="round"/>`;
const word = (x: number, y: number, t: string, size: number, bold = false): string =>
  `<text x="${f(x)}" y="${f(y)}" font-size="${f(size)}"${bold ? ' font-weight="700"' : ''} text-anchor="middle" fill="${INK}" ${FONT}>${esc(t)}</text>`;

/* Shading: each material lit from the left (a standing cylinder) or from above (a lying one), so a part reads as the
   round thing it is. Kept as gradients in the drawing's own <defs>; `flat` is the plain colour a flow symbol uses. */
const SHADES = {
  steel: { flat: STEEL, stops: ['#8996A1', '#F1F4F7', '#CBD4DB', '#96A3AE', '#7A8792'] },
  blue: { flat: BLUE, stops: ['#173F73', '#5A9BE0', '#2A6FB5', '#1B4F8F', '#133764'] },
  clear: { flat: '#E8F3F9', stops: ['#B4CCDB', '#F8FCFE', '#DDEBF4', '#C5D9E6', '#A9C2D2'] },
  tank: { flat: '#7FAE8B', stops: ['#3E7557', '#A9D1B6', '#6FA886', '#4A8163', '#356A4D'] },
  frp: { flat: '#EADFC4', stops: ['#B9A67C', '#F7EFD8', '#E3D5B0', '#C2B088', '#A9966C'] },
  cap: { flat: CAP, stops: ['#101B24', '#55697A', '#2B3D4A', '#1A2832', '#0F1A22'] },
  brass: { flat: BRASS, stops: ['#8F6F20', '#F6E3A0', '#D2AE4E', '#A9872F', '#86661A'] },
  cast: { flat: '#6C8CAA', stops: ['#3F5F7E', '#9DB7CE', '#6C8CAA', '#4C6C8A', '#3A5874'] },
  white: { flat: '#FFFFFF', stops: ['#C6D1DA', '#FFFFFF', '#EDF2F6', '#D3DCE3', '#B9C6D0'] },
  grey: { flat: '#8D99A3', stops: ['#55626C', '#BCC6CE', '#8D99A3', '#6A7781', '#515D67'] }
} as const;
type Shade = keyof typeof SHADES;
/** `across`: lit from the left (a standing part); otherwise from above (a lying one). */
type Paint = (name: Shade, across?: boolean) => string;
const flatPaint: Paint = (name) => SHADES[name].flat;
const shadeDefs = (id: string): string => `<defs>${(Object.keys(SHADES) as Shade[]).flatMap((n) => [true, false].map((across) =>
  `<linearGradient id="${id}${n}${across ? 'a' : 'd'}" x1="0" y1="0" x2="${across ? 1 : 0}" y2="${across ? 0 : 1}">${SHADES[n].stops.map((c, i) => `<stop offset="${[0, 0.22, 0.5, 0.82, 1][i]}" stop-color="${c}"/>`).join('')}</linearGradient>`)).join('')}</defs>`;
const EDGE = '#1F3442';
const shadow = (y: number, rx: number): string => `<ellipse cx="0" cy="${f(y)}" rx="${f(rx)}" ry="3.4" fill="#0B2433" opacity="0.14"/>`;

/** A part as it looks on site, drawn from its maker's own drawing (the sources are with PART_SPECS). */
function drawReal(it: LayoutItem, w: number, h: number, m: 1 | -1, v: 1 | -1, G: Paint): string {
  const top = -h / 2, bot = h / 2;
  /* A nozzle from x1 to x2 along y, and a nut where it meets its part. */
  const noz = (x1: number, x2: number, y: number, t = 6) => rect(Math.min(x1, x2), y - t / 2, Math.abs(x2 - x1), t, 0, G('steel'), EDGE, 1.1);
  const nut = (x: number, y: number, t = 9) => rect(x - 2, y - t / 2, 4, t, 0.6, '#6D7A85', EDGE, 0.9);
  switch (it.kind) {
    case 'tank': {
      const s = specOf(it);
      if (s?.shape === 'pressure') {
        /* A pressure tank on its stand, its valve on the one connection at the top. */
        return shadow(bot - 1, w / 2 - 2) + rect(-3, top, 6, 10, 0, G('steel', true), EDGE, 1.1) + line(-7, top + 5, 7, top + 5, BLUE, 3)
          + rect(-w * 0.3, bot - 4, w * 0.6, 3.5, 1, '#3A4852', EDGE, 0.9)
          + rect(-w / 2 + 1, top + 9, w - 2, h - 9 - 4, Math.min(w / 2 - 1, 15), G('white', true), '#7F8F9B', 1.3)
          + line(-w / 2 + 3, top + 9 + (h - 13) * 0.5, w / 2 - 3, top + 9 + (h - 13) * 0.5, STEEL_D, 1);
      }
      /* A vertical polyethylene tank (JoJo's drawing): ribbed wall, shallow domed roof with its clip-on lid off-centre,
         the inlet high (its float valve inside), the outlet at the foot. */
      const bw = w - 2 * NZ, t0 = top + 5, bh = h - 5, sh = t0 + Math.min(18, bh * 0.17);
      const lid = Math.max(10, Math.min(bw * 0.6, s && s.w >= 1000 ? bw * 480 / s.w : bw * 0.34)), lx = -m * bw * 0.15;
      const ribs = [0, 1, 2, 3, 4, 5].map((i) => { const y = sh + 7 + i * (bot - 9 - sh - 7) / 5; return `<line x1="${f(-bw / 2 + 1)}" y1="${f(y)}" x2="${f(bw / 2 - 1)}" y2="${f(y)}" stroke="#244B36" stroke-width="1.1" opacity="0.55"/><line x1="${f(-bw / 2 + 1)}" y1="${f(y + 1.6)}" x2="${f(bw / 2 - 1)}" y2="${f(y + 1.6)}" stroke="#FFFFFF" stroke-width="1" opacity="0.4"/>`; }).join('');
      return shadow(bot - 1, bw / 2 + 4) + noz(-m * bw / 2, -m * w / 2, top + 0.2 * h) + noz(m * bw / 2, m * w / 2, bot - 0.12 * h)
        + path(`M${f(-bw / 2)} ${f(bot)} L${f(-bw / 2)} ${f(sh)} C${f(-bw / 2)} ${f(t0 + 2)} ${f(-bw * 0.2)} ${f(t0)} 0 ${f(t0)} C${f(bw * 0.2)} ${f(t0)} ${f(bw / 2)} ${f(t0 + 2)} ${f(bw / 2)} ${f(sh)} L${f(bw / 2)} ${f(bot)} Z`, G('tank', true), '#244B36', 1.4)
        + ribs + rect(lx - lid / 2, top, lid, 7, 2.5, '#2F6347', '#1B3D2B', 1.1)
        + nut(-m * (bw / 2 + 1), top + 0.2 * h) + nut(m * (bw / 2 + 1), bot - 0.12 * h);
    }
    case 'frp': {
      /* A composite pressure vessel on its black base, in the blue of the ones fitted (the owner's photographs of
         12 November), a control valve with its display on the top opening, the pipework at the valve. */
      const bw = w - 2 * NZ, hw = Math.max(22, bw * 0.7), by = top + 20, yh = top + 10, bb = bot - 6, d = Math.min(bw * 0.5, 18);
      return shadow(bot - 1, bw / 2 + 3) + noz(-hw / 2, -w / 2, yh) + noz(hw / 2, w / 2, yh)
        + rect(-bw * 0.46, bot - 8, bw * 0.92, 8, 2, G('cap', true), '#0C151C', 1.1)
        + path(`M${f(-bw / 2)} ${f(by + d)} C${f(-bw / 2)} ${f(by + d * 0.2)} ${f(-bw * 0.25)} ${f(by)} 0 ${f(by)} C${f(bw * 0.25)} ${f(by)} ${f(bw / 2)} ${f(by + d * 0.2)} ${f(bw / 2)} ${f(by + d)} L${f(bw / 2)} ${f(bb - d * 0.6)} C${f(bw / 2)} ${f(bb)} ${f(bw * 0.25)} ${f(bb + 1)} 0 ${f(bb + 1)} C${f(-bw * 0.25)} ${f(bb + 1)} ${f(-bw / 2)} ${f(bb)} ${f(-bw / 2)} ${f(bb - d * 0.6)} Z`, G('blue', true), '#12325A', 1.3)
        + `<rect x="${f(-bw / 2 + 3)}" y="${f(by + d)}" width="${f(Math.max(2, bw * 0.16))}" height="${f(Math.max(4, bb - by - d * 1.8))}" rx="2" fill="#FFFFFF" opacity="0.16"/>`
        + rect(-5.5, by - 4, 11, 7, 1, G('cap', true), '#0C151C', 1)
        + rect(-hw / 2, top, hw, 17, 4, G('cap', true), '#0C151C', 1.2)
        + rect(-hw / 2 + 4, top + 3.5, hw - 8, 6, 1, '#12202B', 'none') + rect(-hw / 2 + 6, top + 5, Math.max(3, (hw - 12) * 0.55), 3, 0.5, '#E4572E', 'none')
        + [-4, 0, 4].map((x) => circ(x, top + 13, 0.9, '#8FA0AD', 'none')).join('');
    }
    case 'brine': {
      /* A brine tank beside its softener: the salt goes in under the lid, the brine line at its well, an overflow at the side. */
      const bw = w - 4, t0 = top + 6, wx = -m * bw * 0.25;
      return shadow(bot - 1, bw / 2 + 2)
        + rect(-bw / 2, t0, bw, bot - t0 - 1, 5, G('grey', true), '#3F4B55', 1.3)
        + line(-bw / 2 + 2, t0 + (bot - t0) * 0.4, bw / 2 - 2, t0 + (bot - t0) * 0.4, '#4B5861', 0.9) + line(-bw / 2 + 2, t0 + (bot - t0) * 0.4 + 1.6, bw / 2 - 2, t0 + (bot - t0) * 0.4 + 1.6, '#FFFFFF', 0.8, ' opacity="0.35"')
        + rect(m * bw / 2 - (m === 1 ? 1 : 4), t0 + 9, 5, 4, 1, '#D5DEE5', EDGE, 0.8)
        + rect(-bw / 2 - 1.5, top + 2, bw + 3, 6, 2.5, G('cap', true), '#0C151C', 1.1)
        + rect(wx - 4, top, 8, 4.5, 1, G('cap', true), '#0C151C', 0.9);
    }
    case 'dosing': {
      /* A chemical dosing set as it is fitted (the owner's photographs): the pump on its translucent tank, its suction
         down into the chemical, its tube from the pump head to the line. */
      const bw = w - 4, th = h - 24, t0 = bot - th, xp = m * bw * 0.12;
      return shadow(bot - 1, bw / 2 + 2)
        + rect(-bw / 2, t0, bw, th - 1, 6, G('white', true), '#8FA0AD', 1.3)
        + `<rect x="${f(-bw / 2 + 2.5)}" y="${f(t0 + th * 0.42)}" width="${f(bw - 5)}" height="${f(th * 0.58 - 4)}" rx="4" fill="#9CC8E8" opacity="0.5"/>`
        + line(xp, t0 - 1, xp, bot - 7, '#7F99AB', 1.2)
        + rect(-m * bw * 0.28 - 6, t0 - 3.5, 12, 5, 1.5, '#DDE5EC', '#8FA0AD', 0.9)
        + rect(xp - 9, top + 6, 18, 16.5, 2.5, G('blue', true), '#12325A', 1.1)
        + circ(xp, top + 14.5, 4.6, '#FFFFFF', '#12325A', 0.9) + line(xp, top + 14.5, xp + 2.6, top + 11.8, '#12325A', 1)
        + rect(xp - 2.2, top, 4.4, 6.5, 0.8, '#DDE5EC', '#8FA0AD', 0.9);
    }
    case 'roplant': {
      /* A plant as it arrives, pre-made (the owner's photographs of 12 November). On a frame: the membrane vessels lying
         one over another, the control box with its screen, the flow meters, the upright multistage pump, the cartridge
         filter at the feed. In a cabinet on wheels: the control box and gauges over the housings. Drawn the one way
         round and turned over for the other, so the feed is always on the side the water comes from. */
      const pl = plantOf(it), bw = w - 2 * NZ, L = -bw / 2, R = bw / 2, yo = top + 0.35 * h, yi = bot - 18;
      const feed = noz(L, -w / 2, yi, 7) + noz(R, w / 2, yo, 6) + rect(R - 14, bot - 6, 6, 6, 0, G('steel', true), EDGE, 1.1);
      let body: string;
      if (pl.form === 'cabinet') {
        const wy = top + 38, wh = h - 6 - 38 - 12;
        body = shadow(bot - 1, bw / 2 + 2) + feed
          + circ(L + 6, bot - 3, 2.6, RED, '#7E2415', 0.8) + circ(R - 6, bot - 3, 2.6, RED, '#7E2415', 0.8)
          + rect(L, top, bw, h - 6, 2, G('steel', true), EDGE, 1.3)
          + circ(L + bw * 0.17, top + 11, 4.2, '#FFFFFF', EDGE, 0.9) + circ(L + bw * 0.17, top + 23, 4.2, '#FFFFFF', EDGE, 0.9)
          + line(L + bw * 0.17, top + 11, L + bw * 0.17 + 2.4, top + 9, RED, 0.9) + line(L + bw * 0.17, top + 23, L + bw * 0.17 + 2.4, top + 21, RED, 0.9)
          + rect(L + bw * 0.36, top + 5, bw * 0.56, 27, 1.5, '#F6F8FA', '#7F8F9B', 1) + rect(L + bw * 0.42, top + 9, bw * 0.34, 10, 1, '#1F2D37', 'none')
          + circ(L + bw * 0.82, top + 24, 1.5, '#55626C', 'none')
          + rect(L + 4, wy, bw - 8, wh, 1.5, '#2B3A45', EDGE, 0.9)
          + rect(L + 8, wy + 4, 11, wh - 8, 3, G('blue', true), '#12325A', 0.9)
          + [...Array(Math.max(1, Math.min(2, pl.n || 1))).keys()].map((i) => rect(L + 23, wy + 5 + i * 10, bw - 31, 6.5, 3.2, G('white'), '#7F8F9B', 0.8)).join('')
          + [0, 1, 2].map((i) => line(L + 6, bot - 14 + i * 2.6, R - 6, bot - 14 + i * 2.6, '#6D7A85', 0.8)).join('');
      } else {
        const vh = Number(pl.code.slice(0, 2)) >= 80 ? 12 : Number(pl.code.slice(0, 2)) >= 40 || !pl.code ? 8.5 : 6.5, gap = 3.5;
        const n = pl.n || (pl.lph >= 6000 ? 8 : 6), deep = n > 4, rows = deep ? Math.ceil(n / 2) : n;
        const x1 = L + 7, x2 = R - 7 - (deep ? 5 : 0), vy = (i: number) => top + 10 + i * (vh + gap);
        const vessel = (x: number, y: number, back: boolean) => `<g${back ? ' opacity="0.72"' : ''}>${rect(x, y, x2 - x1, vh, vh / 2, G('white'), back ? '#9FAEBB' : '#7F8F9B', 1.1)}`
          + `${rect(x, y, 4.5, vh, 2, '#D5DEE5', '#7F8F9B', 0.8)}${rect(x + x2 - x1 - 4.5, y, 4.5, vh, 2, '#D5DEE5', '#7F8F9B', 0.8)}</g>`;
        const px0 = L + bw * 0.1, fx = L + 11, xp = bw * 0.27, ly = bot - 12;
        body = shadow(bot - 1, bw / 2 + 2) + feed
          + line(L + 1.5, top + 3, L + 1.5, bot - 4, STEEL_D, 2.4) + line(R - 1.5, top + 3, R - 1.5, bot - 4, STEEL_D, 2.4) + line(L + 1.5, top + 3, R - 1.5, top + 3, STEEL_D, 2.4)
          + (deep ? [...Array(rows).keys()].map((i) => vessel(x1 + 5, vy(i) - 3.5, true)).join('') : '')
          + [...Array(rows).keys()].map((i) => vessel(x1, vy(i), false)).join('')
          + line(fx + 8, ly, R - 6, ly, '#5E6B75', 4.6) + line(fx + 8, ly - 0.9, R - 6, ly - 0.9, '#A9B4BD', 1.4)
          + rect(fx - 6.5, bot - 5 - 38, 13, 38, 3, G('grey', true), '#2B3640', 1.1) + rect(fx - 8, bot - 5 - 41, 16, 4.5, 1.5, '#55626C', '#2B3640', 0.9)
          + line(fx, bot - 5 - 41, fx, bot - 5 - 46, '#6D7A85', 1.4) + circ(fx, bot - 5 - 49, 3.3, '#FFFFFF', EDGE, 0.9)
          + [0, 1, 2].map((i) => { const x = bw * 0.01 + i * 9; return rect(x - 1.7, top + 13, 3.4, h - 13 - 24, 1.5, G('clear', true), '#7F99AB', 0.8) + rect(x - 1.7, top + 30 + i * 5, 3.4, 3.2, 0.6, MARK, 'none'); }).join('')
          + rect(px0, top + 6, 31, 37, 2, '#F6F8FA', '#7F8F9B', 1.2) + rect(px0 + 5, top + 10, 15, 9.5, 1, '#1F2D37', 'none')
          + circ(px0 + 7, top + 27, 1.7, RED, 'none') + circ(px0 + 13.5, top + 27, 1.7, '#2E9E5B', 'none') + circ(px0 + 20, top + 27, 1.7, '#55626C', 'none') + circ(px0 + 7, top + 34, 1.7, '#55626C', 'none') + circ(px0 + 13.5, top + 34, 1.7, '#55626C', 'none')
          + rect(xp - 8, bot - 8.5, 16, 4, 1, '#3A4852', EDGE, 0.9) + rect(xp - 4.6, bot - 8 - 30, 9.2, 30, 1.5, G('steel', true), EDGE, 1.1)
          + rect(xp - 7.5, bot - 8 - 30 - 17, 15, 17.5, 2, G('blue', true), '#12325A', 1.1) + rect(xp - 5.5, bot - 8 - 30 - 20, 11, 3.5, 1, G('cap', true), '#0C151C', 0.9)
          + rect(L, bot - 5, bw, 4, 1, G('steel'), EDGE, 1);
      }
      return m === 1 ? body : `<g transform="scale(-1 1)">${body}</g>`;
    }
    case 'bb20': case 'cartridge': {
      /* A filter housing (Pentek): the cap with its ports and red pressure-relief button, the sump under it — a Big Blue's
         blue, a 10 in housing's clear with its cartridge showing. Two or three Big Blues stand on one white bracket,
         joined cap to cap; a whole-house unit carries its UV across the top (the owner's photographs of 12 November). */
      const big = it.kind === 'bb20', r = rowOf(it), up = r.uv ? 16 : 0, t1 = top + up, yc = t1 + 7;
      const bw = (w - 2 * NZ - (r.n - 1) * UNIT) / r.n - 4, unit = bw + 4 + UNIT, x0 = -(r.n - 1) * unit / 2;
      const one = (x: number): string => {
        const sump = `M${f(x - bw / 2)} ${f(t1 + 12)} L${f(x - bw / 2 + 1.5)} ${f(bot - 9)} Q${f(x - bw / 2 + 1.5)} ${f(bot)} ${f(x - bw / 2 + 9)} ${f(bot)} L${f(x + bw / 2 - 9)} ${f(bot)} Q${f(x + bw / 2 - 1.5)} ${f(bot)} ${f(x + bw / 2 - 1.5)} ${f(bot - 9)} L${f(x + bw / 2)} ${f(t1 + 12)} Z`;
        const lugs = [-0.22, 0, 0.22].map((q) => `<line x1="${f(x + bw * q)}" y1="${f(bot - 7)}" x2="${f(x + bw * q)}" y2="${f(bot - 1.5)}" stroke="${big ? '#0E2A4E' : '#7F99AB'}" stroke-width="1.2" opacity="0.6"/>`).join('');
        return path(sump, G(big ? 'blue' : 'clear', true), big ? '#12325A' : '#7F99AB', 1.3)
          + (big ? `<rect x="${f(x - bw / 2 + 6)}" y="${f(t1 + 17)}" width="${f(bw - 12)}" height="${f(bot - t1 - 17 - 10)}" rx="2" fill="#FFFFFF" opacity="0.13"/>`
            : rect(x - bw / 2 + 5.5, t1 + 17, bw - 11, bot - t1 - 17 - 8, 2, '#FFFFFF', '#B7C6D1', 1) + [0.25, 0.42, 0.58, 0.75].map((q) => line(x - bw / 2 + 6.5, t1 + 17 + (bot - t1 - 25) * q, x + bw / 2 - 6.5, t1 + 17 + (bot - t1 - 25) * q, '#C9D5DE', 0.9)).join(''))
          + lugs
          + rect(x - (bw / 2 + 2), t1 + 7.5, bw + 4, 7, 1.5, G('cap', true), '#0C151C', 1.1)
          + rect(x - (bw / 2 - 1), t1 + 1.5, bw - 2, 8, 3, G('cap', true), '#0C151C', 1.1)
          + rect(x - 2.2, t1 - 0.5, 4.4, 3.2, 1, RED, '#7E2415', 0.8);
      };
      const xs = [...Array(r.n).keys()].map((i) => x0 + i * unit), xl = xs[0]! - (bw / 2 + 2), xr = xs[r.n - 1]! + bw / 2 + 2;
      const bracket = r.n > 1 ? line(xl + 1, t1 + 4, xl + 1, bot, '#DCE3E9', 2.6) + line(xr - 1, t1 + 4, xr - 1, bot, '#DCE3E9', 2.6) + rect(xl - 1, t1 + 3, xr - xl + 2, 5, 1.5, G('white'), '#8FA0AD', 1) : '';
      /* The UV on its clips over the bracket: the water rises to it at the far end and leaves at the end it came in. */
      const uv = r.uv ? line(m * (xr - 5), t1 + 6, m * (xr - 5), top + 6, '#5E6B75', 4) + rect(xl + 3, top + 1.5, xr - xl - 6, 9, 4.5, G('steel'), EDGE, 1.1)
        + rect(-m * (xr - 3) - 3.5, top + 0.5, 7, 11, 2, G('cap', true), '#0C151C', 1) + rect(xl + (xr - xl) * 0.3, top + 0.8, 4, 10.4, 1, '#B9C6D0', EDGE, 0.7) + rect(xl + (xr - xl) * 0.7 - 4, top + 0.8, 4, 10.4, 1, '#B9C6D0', EDGE, 0.7) : '';
      const outY = r.uv ? top + 6 : yc;
      return noz(xl, -w / 2, yc) + (r.uv ? noz(m * xr, m * w / 2, outY) + noz(-m * xr, -m * w / 2, yc) : noz(xr, w / 2, yc))
        + bracket + xs.slice(1).map((x) => noz(x - unit + bw / 2 + 2, x - bw / 2 - 2, yc)).join('')
        + xs.map(one).join('') + uv
        + nut(xl - 1.5, yc) + (r.uv ? nut(m * (xr + 1.5), outY) : nut(xr + 1.5, yc));
    }
    case 'uv': {
      /* A UV chamber as its maker prefers it fitted (VIQUA): upright, the water in at the foot and out at the top, the
         lamp's connector and lead on top. */
      const cw = w - 2 * NZ, ct = top + 11, cb = bot - 1, mid = (ct + cb) / 2;
      return noz(-m * cw / 2, -m * w / 2, bot - 12) + noz(m * cw / 2, m * w / 2, top + 22)
        + `<path d="M${f(m * 5)} ${f(top + 5)} q${f(m * 9)} -1 ${f(m * 11)} 9" fill="none" stroke="#1F2D37" stroke-width="1.6" stroke-linecap="round"/>`
        + rect(-cw / 2, ct, cw, cb - ct, cw * 0.28, G('steel', true), EDGE, 1.3)
        + rect(-cw / 2 - 1, ct + 5, cw + 2, 3.5, 1, G('steel', true), EDGE, 0.9) + rect(-cw / 2 - 1, cb - 9, cw + 2, 3.5, 1, G('steel', true), EDGE, 0.9)
        + rect(-cw / 2 + 2, mid - 9, cw - 4, 18, 1.5, '#FFFFFF', '#B7C6D1', 0.8)
        + `<text transform="translate(${f(2.9)} ${f(mid)}) rotate(-90)" font-size="8" font-weight="700" text-anchor="middle" fill="${INK}" ${FONT}>UV</text>`
        + rect(-5, top + 1, 10, 11, 2, G('cap', true), '#0C151C', 1.1)
        + nut(-m * (cw / 2 + 1.5), bot - 12) + nut(m * (cw / 2 + 1.5), top + 22);
    }
    case 'pump': {
      /* A centrifugal booster pump: the casing with its suction along the shaft and its delivery on top, the finned
         motor and its fan cover behind, on its base. */
      const rv = 14, xv = -m * (w / 2 - NZ - rv), m1 = xv + m * rv * 0.7, m2 = m * (w / 2 - 9), mm = (m1 + m2) / 2;
      const fins = [0.2, 0.38, 0.56, 0.74].map((q) => line(m1 + (m2 - m1) * q, -9.5, m1 + (m2 - m1) * q, 9.5, '#7A8792', 1)).join('');
      return shadow(bot - 1.5, w / 2 - 5)
        + noz(xv - m * rv, -m * w / 2, 0, 9) + rect(xv - 4.5, top, 9, -rv - top + 3, 0, G('steel', true), EDGE, 1.1) + rect(xv - 7, top, 14, 3, 0.6, '#6D7A85', EDGE, 0.9)
        + line(xv, rv - 1, xv, bot - 5, '#2A3944', 3.5) + line(mm, 11, mm, bot - 5, '#2A3944', 3.5) + rect(-w / 2 + 9, bot - 5.5, w - 15, 3.6, 1, '#3A4852', EDGE, 0.9)
        + rect(Math.min(m1, m2), -11.5, Math.abs(m2 - m1), 23, 3, G('steel'), EDGE, 1.3) + fins
        + rect(Math.min(m2, m2 + m * 7), -10.5, 7, 21, 2.5, G('cap'), '#0C151C', 1.1)
        + rect(mm - 5, -17, 10, 6, 1, G('cap'), '#0C151C', 1)
        + circ(xv, 0, rv, G('cast', true), '#263B4A', 1.3) + circ(xv, 0, 8.5, 'none', '#263B4A', 0.8) + circ(xv, 0, 4, '#263B4A', 'none')
        + nut(xv - m * (rv + 2), 0, 12);
    }
    case 'ro': {
      /* An RO unit on its bracket: the membrane housing across the top, the pre-filters under it, the reject line down. */
      const bw = w - 2 * NZ, bh = h - 8, sw = (bw - 20) / 3;
      const sumps = [0, 1, 2].map((i) => { const x = -bw / 2 + 5 + i * (sw + 5); return rect(x, top + 19, sw, 4, 1, '#DDE5EC', '#8FA0AD', 0.9) + rect(x + 0.8, top + 23, sw - 1.6, bh - 27, 3, G('clear', true), '#7F99AB', 1)
        + rect(x + 3, top + 26, sw - 6, bh - 33, 1.5, '#FFFFFF', '#C9D5DE', 0.7); }).join('');
      return noz(-bw / 2, -w / 2, 0, 5) + noz(bw / 2, w / 2, 0, 5) + rect(-3, bot - 9, 6, 9, 0, G('steel', true), EDGE, 1.1)
        + rect(-bw / 2, top, bw, bh, 3, G('white', true), '#8FA0AD', 1.2)
        + rect(-bw / 2 + 4, top + 4, bw - 8, 11, 5.5, G('white'), '#8FA0AD', 1.1) + rect(bw / 2 - 10, top + 4, 5, 11, 1.5, '#D5DEE5', '#8FA0AD', 0.9) + sumps;
    }
    case 'valve':
      /* A ball valve: brass body between its nuts, the red lever on its stem. */
      return rect(-w / 2, -5.5, 9, 11, 1.2, G('brass'), '#6B5416', 1.1) + rect(w / 2 - 9, -5.5, 9, 11, 1.2, G('brass'), '#6B5416', 1.1)
        + rect(-9.5, -7.5, 19, 15, 6, G('brass'), '#6B5416', 1.2) + rect(-2.2, -12.5, 4.4, 6, 0.5, G('brass', true), '#6B5416', 1)
        + `<path d="M0 -13 L${f(m * 15.5)} -16" fill="none" stroke="#8F2A19" stroke-width="6.4" stroke-linecap="round"/><path d="M0 -13 L${f(m * 15.5)} -16" fill="none" stroke="${RED}" stroke-width="4.4" stroke-linecap="round"/>`;
    case 'nrv':
      /* A non-return valve: a brass body with the arrow cast on it, the way it lets the water through. */
      return rect(-w / 2, -5.5, 8, 11, 1.2, G('brass'), '#6B5416', 1.1) + rect(w / 2 - 8, -5.5, 8, 11, 1.2, G('brass'), '#6B5416', 1.1)
        + rect(-w / 2 + 7, -8, w - 14, 16, 3.5, G('brass'), '#6B5416', 1.2)
        + path(`M${f(-m * 7)} 0 L${f(m * 6)} 0 M${f(m * 2)} -4 L${f(m * 6)} 0 L${f(m * 2)} 4`, 'none', '#5A4510', 1.8);
    case 'gauge': {
      /* A pressure gauge: steel case, white dial with its scale and needle, on a brass stem. */
      const cy = -v * (h / 2 - 13.5), y1 = cy + v * 12, y2 = v * h / 2, pt = (a: number, r: number) => `${f(Math.cos(a * Math.PI / 180) * r)} ${f(cy + Math.sin(a * Math.PI / 180) * r)}`;
      const ticks = [135, 180, 225, 270, 315, 360, 405].map((a) => `<path d="M${pt(a, 6.2)} L${pt(a, 8.2)}" stroke="#1F2D37" stroke-width="0.9"/>`).join('');
      return rect(-2.6, Math.min(y1, y2), 5.2, Math.abs(y2 - y1), 0, G('brass', true), '#6B5416', 1) + rect(-4.5, cy + v * 12.5 - (v === 1 ? 0 : 4.5), 9, 4.5, 0.8, G('brass', true), '#6B5416', 0.9)
        + circ(0, cy, 13, G('steel', true), EDGE, 1.3) + circ(0, cy, 10.3, '#FFFFFF', '#55626C', 0.8)
        + `<path d="M${pt(135, 8.2)} A8.2 8.2 0 1 1 ${pt(405, 8.2)}" fill="none" stroke="#1F2D37" stroke-width="0.9"/>` + ticks
        + `<path d="M0 ${f(cy)} L${pt(300, 7.4)}" stroke="${RED}" stroke-width="1.6" stroke-linecap="round"/>` + circ(0, cy, 1.7, '#1F2D37', 'none');
    }
    case 'bypass':
      /* A bypass valve at a control valve (Clack's): a dark body, its two red handles. */
      return rect(-w / 2, -5, 8, 10, 1, G('cap'), '#0C151C', 1) + rect(w / 2 - 8, -5, 8, 10, 1, G('cap'), '#0C151C', 1)
        + rect(-w / 2 + 7, -8.5, w - 14, 17, 3.5, G('cap'), '#0C151C', 1.2)
        + rect(-9.5, -13, 6, 5.5, 1.5, RED, '#7E2415', 0.9) + rect(3.5, -13, 6, 5.5, 1.5, RED, '#7E2415', 0.9);
    case 'drain':
      /* A drain line never joins the drain: it ends above a tundish, the gap between them open (EN 1717, ASME A112.1.2;
         the Fleck 5600 manual: twice the pipe's diameter, never under 1 in). */
      return rect(-3.5, top, 7, 9, 0, G('steel', true), EDGE, 1.1)
        + line(-10, top + 12, -6, top + 12, STEEL_D, 1.2) + line(6, top + 12, 10, top + 12, STEEL_D, 1.2)
        + path(`M-11 ${f(top + 15)} L11 ${f(top + 15)} L4 ${f(top + 25)} L4 ${f(top + 31)} L-4 ${f(top + 31)} L-4 ${f(top + 25)} Z`, G('white', true), EDGE, 1.3)
        + line(-14, top + 32, 14, top + 32, EDGE, 2.5) + line(-9, top + 35.5, 9, top + 35.5, EDGE, 1.5);
    case 'other': {
      /* Equipment of no listed kind: a plain cabinet between its two connections, under the name the technician gave it. */
      const bw = w - 2 * NZ;
      return shadow(bot - 1, bw / 2 + 2) + noz(-bw / 2, -w / 2, 0, 6) + noz(bw / 2, w / 2, 0, 6)
        + rect(-bw / 2, top + 1, bw, h - 3, 3.5, G('white', true), '#7F8F9B', 1.3) + rect(-bw / 2, top + 1, bw, 7, 3, G('grey'), '#55626C', 1)
        + line(-bw / 2 + 5, top + 15, bw / 2 - 5, top + 15, '#C6D1DA', 1) + circ(bw / 2 - 7, bot - 9, 2.2, '#8FA0AD', 'none')
        + nut(-(bw / 2 + 1.5), 0) + nut(bw / 2 + 1.5, 0);
    }
    case 'inlet': case 'outlet': {
      /* The supply coming through the wall, or the line going on into the building. */
      const far = (it.kind === 'inlet' ? -m : m), wx = far > 0 ? w / 2 - 7 : -w / 2;
      const bricks = [-8, -1, 6].map((y) => line(wx, y, wx + 7, y, '#A79B8A', 0.9)).join('');
      return noz(far > 0 ? wx : wx + 7, -far * w / 2, 0, 7)
        + rect(wx, top + 2, 7, h - 4, 0, '#E4DDD2', '#8A7F70', 1) + bricks
        + path(`M${f(-m * 4)} -2.2 L${f(m * 1)} 0 L${f(-m * 4)} 2.2`, 'none', EDGE, 1.3)
        + word(-far * 5, top + 8, it.kind === 'inlet' ? 'IN' : 'OUT', 9, true);
    }
    default: return '';
  }
}

/** A part as a flow-diagram symbol (ISO 10628-2 and ISA-5.1 in form: a valve two triangles tip to tip, a ball valve with
 *  its ball, a pump a circle with its delivery, a filter crossed by its element, an instrument a circle with its letters). */
function drawFlow(it: LayoutItem, w: number, h: number): string {
  const top = -h / 2, bot = h / 2, white = '#FFFFFF';
  const bow = `M${f(-w / 2)} ${f(top)} L0 0 L${f(-w / 2)} ${f(bot)} Z M${f(w / 2)} ${f(top)} L0 0 L${f(w / 2)} ${f(bot)} Z`;
  switch (it.kind) {
    case 'tank': return rect(-w / 2, top, w, h, 3, white) + `<path d="M${f(-w / 2 + 5)} ${f(top + 16)} q6 -5 12 0 t12 0 t12 0 t10 0" fill="none" stroke="${PIPE}" stroke-width="1.6"/>`;
    case 'frp': return rect(-w / 2, top + 10, w, h - 10, w / 2, white) + rect(-7, top, 14, 10, 1, white);
    case 'bb20': case 'cartridge': { const n = rowOf(it).n; return rect(-w / 2, top, w, h, 3, white) + line(-w / 2, bot, w / 2, top, INK, 1.5, ' stroke-dasharray="4 3"') + (n > 1 ? `<text x="0" y="5" font-size="12" font-weight="700" text-anchor="middle" fill="${INK}" ${FONT} stroke="${HALO}" stroke-width="3" paint-order="stroke">×${n}</text>` : ''); }
    /* A brine tank an open tank with its name; a dosing set a pump over its tank; a plant that comes pre-made a framed unit. */
    case 'brine': return path(`M${f(-w / 2)} ${f(top)} L${f(-w / 2)} ${f(bot)} L${f(w / 2)} ${f(bot)} L${f(w / 2)} ${f(top)}`, white) + word(0, 6, 'Brine', 11, true);
    case 'dosing': return rect(-w / 2, top + 4, w, h - 22, 3, white) + line(0, bot - 18, 0, bot - 16, INK, 2) + circ(0, bot - 9, 8.5, white) + path(`M-3.5 ${f(bot - 13)} L4.5 ${f(bot - 9)} L-3.5 ${f(bot - 5)} Z`, INK, INK, 1);
    case 'roplant': return rect(-w / 2, top, w, h, 3, white) + rect(-w / 2 + 4, top + 4, w - 8, h - 8, 2, white, INK, 1.2) + word(0, 5, 'RO', 14, true);
    case 'other': return rect(-w / 2, top, w, h, 3, white) + line(-w / 2 + 6, top + 8, w / 2 - 6, top + 8, INK, 1.5);
    case 'uv': return rect(-w / 2, top, w, h, h / 2, white) + word(0, 4, 'UV', 10, true);
    case 'pump': return circ(0, 0, w / 2, white) + path('M-6 -9 L10 0 L-6 9 Z', INK, INK, 1);
    case 'ro': return rect(-w / 2, top, w, h, 3, white) + word(0, 5, 'RO', 12, true);
    case 'valve': return path(bow, white) + circ(0, 0, 4, white);
    /* A non-return valve: the valve's two triangles, the side the water comes from filled. */
    case 'nrv': return path(`M${f(w / 2)} ${f(top)} L0 0 L${f(w / 2)} ${f(bot)} Z`, white) + path(`M${f(-w / 2)} ${f(top)} L0 0 L${f(-w / 2)} ${f(bot)} Z`, INK);
    case 'gauge': return line(0, top + 27, 0, bot, INK, 2) + circ(0, top + 13.5, 13, white) + word(0, top + 17.5, 'PI', 10, true);
    case 'bypass': return rect(-w / 2, top, w, h, 3, white) + word(0, 4, 'BP', 10, true);
    case 'drain': return drawReal(it, w, h, 1, 1, flatPaint);
    case 'inlet': case 'outlet':
      return path(`M${f(-w / 2)} ${f(top)} L${f(w / 2 - 10)} ${f(top)} L${f(w / 2)} 0 L${f(w / 2 - 10)} ${f(bot)} L${f(-w / 2)} ${f(bot)} Z`, white) + word(-4, 4, it.kind === 'inlet' ? 'IN' : 'OUT', 10, true);
    default: return '';
  }
}

/** The pipes that can be drawn: each joins two different parts that are there (a label is a note, not a part). */
function drawnPipes(layout: Layout | null | undefined): Pipe[] {
  const items = Array.isArray(layout?.items) ? layout!.items : [];
  const kind = new Map(items.map((i) => [i.id, i.kind]));
  return (Array.isArray(layout?.pipes) ? layout!.pipes : []).filter((p) => p.from !== p.to && kind.has(p.from) && kind.has(p.to) && kind.get(p.from) !== 'label' && kind.get(p.to) !== 'label');
}

/** Where each part is drawn, as fractions of the sheet: as placed (layout), or in the order the water runs (schematic:
 *  the longest run from the inlet to the outlet one straight line, each part one step after the part a pipe brings water
 *  from; what branches off it above, between the parts it leaves and joins; a drain below; parts on no pipe at the end). */
export function positions(layout: Layout, mode: Mode = 'layout'): Map<string, { x: number; y: number }> {
  let items = Array.isArray(layout?.items) ? layout.items : [];
  const out = new Map<string, { x: number; y: number }>();
  if (mode === 'layout') { for (const it of items) out.set(it.id, { x: clamp01(it.x), y: clamp01(it.y) }); return out; }
  /* A label is a note on the site, not a part the water runs through: the schematic leaves it out. */
  items = items.filter((i) => i.kind !== 'label');
  const ids = new Set(items.map((i) => i.id));
  const pipes = (Array.isArray(layout?.pipes) ? layout.pipes : []).filter((p) => ids.has(p.from) && ids.has(p.to) && p.from !== p.to);
  const into = new Map<string, number>(items.map((i) => [i.id, 0]));
  for (const p of pipes) into.set(p.to, (into.get(p.to) ?? 0) + 1);
  /* Steps by the longest run of pipes before a part. A loop is read from where the water enters it (or, if nothing leads
     in, from its first part placed, the inlet first): the one pipe that closes it back is not counted. */
  const order = [...items].sort((a, b) => (a.kind === 'inlet' ? -1 : 0) - (b.kind === 'inlet' ? -1 : 0));
  const piped = new Set(pipes.flatMap((p) => [p.from, p.to]));
  const outOf = new Map<string, number[]>();
  pipes.forEach((p, i) => outOf.set(p.from, [...(outOf.get(p.from) ?? []), i]));
  const seen = new Map<string, 1 | 2>();
  const closing = new Set<number>();
  const visit = (id: string) => {
    seen.set(id, 1);
    for (const i of outOf.get(id) ?? []) { const to = pipes[i]!.to; const s = seen.get(to); if (s === 1) closing.add(i); else if (!s) visit(to); }
    seen.set(id, 2);
  };
  for (const it of order) if (piped.has(it.id) && (into.get(it.id) ?? 0) === 0 && !seen.has(it.id)) visit(it.id);
  for (const it of order) if (piped.has(it.id) && !seen.has(it.id)) visit(it.id);
  const flow = pipes.filter((_, i) => !closing.has(i));
  const step = new Map<string, number>();
  for (const id of piped) if (!flow.some((p) => p.to === id)) step.set(id, 0);
  for (let round = 0; round < items.length; round += 1) {
    let moved = false;
    for (const p of flow) {
      const a = step.get(p.from);
      if (a !== undefined && (step.get(p.to) ?? -1) < a + 1) { step.set(p.to, a + 1); moved = true; }
    }
    if (!moved) break;
  }
  /* A dosing set joins the line just before the part it doses: drawn there, not at the start of the run. */
  for (const it of items) {
    if (it.kind !== 'dosing' || flow.some((p) => p.to === it.id)) continue;
    const to = flow.filter((p) => p.from === it.id).map((p) => step.get(p.to)).filter((n): n is number => n !== undefined);
    if (to.length) step.set(it.id, Math.min(...to));
  }
  /* The main run: from an inlet to the outlet with the most parts between them (how far each part is from an inlet,
     by its longest way); with no inlet reaching an outlet, back from the outlet furthest along (or, with no outlet, the
     part furthest along), each time to the part one step before. */
  const main = new Set<string>();
  const run = items.filter((i) => piped.has(i.id) && step.has(i.id));
  const ends = run.some((i) => i.kind === 'outlet') ? run.filter((i) => i.kind === 'outlet') : run;
  const far = new Map<string, number>(run.filter((i) => i.kind === 'inlet').map((i) => [i.id, 0]));
  for (let round = 0; round < items.length; round += 1) {
    let moved = false;
    for (const p of flow) { const a = far.get(p.from); if (a !== undefined && (far.get(p.to) ?? -1) < a + 1) { far.set(p.to, a + 1); moved = true; } }
    if (!moved) break;
  }
  const fed = ends.filter((i) => (far.get(i.id) ?? 0) > 0).sort((a, b) => far.get(b.id)! - far.get(a.id)!)[0];
  if (fed) {
    let cur: string | undefined = fed.id;
    while (cur !== undefined && !main.has(cur)) {
      main.add(cur);
      const here: string = cur, d = far.get(here)!;
      cur = d > 0 ? flow.find((p) => p.to === here && far.get(p.from) === d - 1)?.from : undefined;
    }
  } else {
    let cur: string | undefined = [...ends].sort((a, b) => step.get(b.id)! - step.get(a.id)!)[0]?.id;
    while (cur !== undefined && !main.has(cur)) {
      main.add(cur);
      const here: string = cur, st = step.get(here)!;
      cur = st > 0 ? flow.find((p) => p.to === here && step.get(p.from) === st - 1)?.from : undefined;
    }
  }
  /* Parts on no pipe after every piped one (or all in the first column when nothing is piped). */
  const last = step.size ? Math.max(...step.values()) + 1 : 0;
  const loose = items.filter((i) => !step.has(i.id));
  const cols = (loose.length ? last : last - 1) + 1;
  loose.forEach((it, i) => out.set(it.id, { x: (last + 0.5) / cols, y: (i + 0.5) / loose.length }));
  /* Off the main run: above it, a drain below it, one row further out for each more in the same column. */
  const row = new Map<string, number>();
  const used = new Map<string, number>();
  for (const it of items) {
    if (!step.has(it.id) || main.has(it.id)) continue;
    const side = it.kind === 'drain' || it.kind === 'brine' ? 1 : -1, key = `${step.get(it.id)}|${side}`, n = (used.get(key) ?? 0) + 1;
    used.set(key, n);
    row.set(it.id, side * n);
  }
  const up = Math.max(0, ...[...row.values()].map((r) => -r)), down = Math.max(0, ...[...row.values()]);
  const gapUp = up ? Math.min(0.22, 0.4 / up) : 0, gapDown = down ? Math.min(0.24, 0.4 / down) : 0;
  for (const it of items) {
    if (!step.has(it.id)) continue;
    const c = step.get(it.id)!, r = row.get(it.id) ?? 0;
    const tee = it.kind === 'gauge' || it.kind === 'drain' || it.kind === 'brine' || it.kind === 'dosing';
    out.set(it.id, main.has(it.id) ? { x: (c + 0.5) / cols, y: 0.5 } : { x: (tee ? Math.max(c, 0.5) : c + 0.5) / cols, y: 0.5 + (r < 0 ? r * gapUp : r * gapDown) });
  }
  return out;
}

/** The words of a pipe: its size, type and length ("22 mm · Copper · ≈1.2 m"). */
export const pipeWords = (p: Pipe): string => [p.size, p.type, lengthWords(p.mm, p.how)].filter((x) => x && String(x).trim()).join(' · ');
/** A part's name: the one written, else what it is (a vessel by what it holds: "Softener"). */
export const partName = (it: LayoutItem | undefined): string => (it ? ((it.label && String(it.label).trim()) || mediaOf(it)?.part
  || (it.kind === 'frp' && String(it.media ?? '').trim())
  || ((it.kind === 'roplant' || (it.kind === 'bb20' && rowOf(it).n > 1)) && specOf(it)?.words) || own(KIND_WORDS, it.kind) || '') : '');

/* ── Pipe runs: level and plumb, from an outlet to an inlet ── */
const STUB = 14;
/* Room kept between a part and the sheet's edge: a pipe's stub, and its number whole on the sheet (`k`: the words' size). */
const edgeRoom = (k: number): number => STUB + 12 * k + 2;
const near = (a: Pt, b: Pt): boolean => Math.abs(a.x - b.x) < 0.05 && Math.abs(a.y - b.y) < 0.05;
/** A run's corners only: no point twice, none in the middle of a straight. */
function corners(pts: Pt[]): Pt[] {
  const once = pts.filter((p, i) => i === 0 || !near(p, pts[i - 1]!));
  return once.filter((p, i) => {
    if (i === 0 || i === once.length - 1) return true;
    const a = once[i - 1]!, c = once[i + 1]!;
    return !((Math.abs(a.x - p.x) < 0.05 && Math.abs(p.x - c.x) < 0.05) || (Math.abs(a.y - p.y) < 0.05 && Math.abs(p.y - c.y) < 0.05));
  });
}
/** From S (leaving along dS) to E (arriving along dE). `bend`: where a run that must step across does so — as it leaves
 *  (a branch off a shared outlet), as it arrives (joining a shared inlet), or midway. `clear`: room to pass the part. */
function orth(S: Pt, dS: Pt, E: Pt, dE: Pt, bend: 'early' | 'late' | 'mid', clear: number): Pt[] {
  const P1 = { x: S.x + dS.x * STUB, y: S.y + dS.y * STUB }, P2 = { x: E.x - dE.x * STUB, y: E.y - dE.y * STUB };
  const hS = dS.x !== 0, hE = dE.x !== 0;
  /* Ports all but level with each other: one straight pipe, no kink. */
  if (dS.x === dE.x && dS.y === dE.y && (hS ? Math.abs(S.y - E.y) < 3 && (E.x - S.x) * dS.x > 0 : Math.abs(S.x - E.x) < 3 && (E.y - S.y) * dS.y > 0)) return [S, E];
  const at = (a: number, b: number) => (bend === 'early' ? a : bend === 'late' ? b : (a + b) / 2);
  let mid: Pt[] = [];
  if (hS && hE) {
    if (dS.x === dE.x) {
      if ((P2.x - P1.x) * dS.x >= 0) { const mx = at(P1.x, P2.x); mid = [{ x: mx, y: P1.y }, { x: mx, y: P2.y }]; }
      else { const my = Math.abs(P2.y - P1.y) >= 44 ? (P1.y + P2.y) / 2 : Math.max(P1.y, P2.y) + 48; mid = [{ x: P1.x, y: my }, { x: P2.x, y: my }]; }
    } else { const fx = dS.x > 0 ? Math.max(P1.x, P2.x) : Math.min(P1.x, P2.x); mid = [{ x: fx, y: P1.y }, { x: fx, y: P2.y }]; }
  } else if (!hS && !hE) {
    if (dS.y === dE.y) {
      if ((P2.y - P1.y) * dS.y >= 0) { const my = at(P1.y, P2.y); mid = [{ x: P1.x, y: my }, { x: P2.x, y: my }]; }
      else { const mx = Math.abs(P2.x - P1.x) >= 44 ? (P1.x + P2.x) / 2 : Math.max(P1.x, P2.x) + clear; mid = [{ x: mx, y: P1.y }, { x: mx, y: P2.y }]; }
    } else if (Math.abs(P2.x - P1.x) < clear) {
      /* Out one way and in the other with the two in line (a vessel's drain under it): round the side of the part. */
      const sx = P1.x + (P2.x >= P1.x ? clear : -clear); mid = [{ x: sx, y: P1.y }, { x: sx, y: P2.y }];
    } else { const fy = dS.y < 0 ? Math.min(P1.y, P2.y) : Math.max(P1.y, P2.y); mid = [{ x: P1.x, y: fy }, { x: P2.x, y: fy }]; }
  } else if (hS) {
    mid = (P2.x - P1.x) * dS.x >= 0 && (P2.y - P1.y) * dE.y >= 0 ? [{ x: P2.x, y: P1.y }] : [{ x: P1.x, y: P2.y }];
  } else {
    mid = (P2.y - P1.y) * dS.y >= 0 && (P2.x - P1.x) * dE.x >= 0 ? [{ x: P1.x, y: P2.y }] : [{ x: P2.x, y: P1.y }];
  }
  return corners([S, P1, ...mid, P2, E]);
}
const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);
/** The run as a path, each corner an elbow. */
function runPath(all: Pt[]): string {
  /* Two parts on one spot give a run of no length: a point, never a division by nothing. */
  const pts = all.filter((p, i) => i === 0 || dist(p, all[i - 1]!) > 0.05);
  if (!pts.length) return '';
  if (pts.length < 2) return `M${f(pts[0]!.x)} ${f(pts[0]!.y)} L${f(pts[0]!.x)} ${f(pts[0]!.y)}`;
  let d = `M${f(pts[0]!.x)} ${f(pts[0]!.y)}`;
  for (let i = 1; i < pts.length - 1; i += 1) {
    const a = pts[i - 1]!, b = pts[i]!, c = pts[i + 1]!, l1 = dist(a, b), l2 = dist(b, c), r = Math.min(10, l1 / 2, l2 / 2);
    d += ` L${f(b.x - (b.x - a.x) / l1 * r)} ${f(b.y - (b.y - a.y) / l1 * r)} Q${f(b.x)} ${f(b.y)} ${f(b.x + (c.x - b.x) / l2 * r)} ${f(b.y + (c.y - b.y) / l2 * r)}`;
  }
  const z = pts[pts.length - 1]!;
  return `${d} L${f(z.x)} ${f(z.y)}`;
}
/** Where two runs from one port part ways (a tee), or null when one runs along all of the other. */
function partsWays(a: Pt[], b: Pt[]): Pt | null {
  for (let i = 0; i + 1 < a.length && i + 1 < b.length; i += 1) {
    const p = a[i]!, qa = a[i + 1]!, qb = b[i + 1]!, la = dist(p, qa), lb = dist(p, qb);
    if (la < 0.05 || lb < 0.05) return null;
    const ua = { x: (qa.x - p.x) / la, y: (qa.y - p.y) / la }, ub = { x: (qb.x - p.x) / lb, y: (qb.y - p.y) / lb };
    /* The same way within a few degrees: a run all but level is drawn straight, a hair off the level. */
    if (Math.abs(ua.x - ub.x) > 0.1 || Math.abs(ua.y - ub.y) > 0.1) return i === 0 ? null : p;
    if (Math.abs(la - lb) > 0.05) { const l = Math.min(la, lb); return { x: p.x + ua.x * l, y: p.y + ua.y * l }; }
  }
  return null;
}

export interface Box { x: number; y: number; w: number; h: number; m: 1 | -1; v: 1 | -1 }
/** A part's centre as drawn: where it was placed, kept on the sheet with room for a pipe to leave it by any side (its
 *  number whole on the sheet) and for its name under it. `k`: the words' size (the phone's are larger). */
const keptOnSheet = (c: Pt, b: { w: number; h: number }, k: number, W: number, H: number): Pt => {
  const room = edgeRoom(k);
  return { x: Math.min(W - b.w / 2 - room, Math.max(b.w / 2 + room, c.x)), y: Math.min(H - b.h / 2 - Math.max(22 * k, room), Math.max(b.h / 2 + room, c.y)) };
};
/** The most a layout holds (the Ops API refuses more). */
export const LAYOUT_MAX = { items: 60, pipes: 120 } as const;
/** A free place for a part added from a list: the first spot on a grid, left to right, that no part is on; once the
 *  grid is full, the spots between its rows and columns; and on a sheet with a part on every one, the spot furthest from
 *  any part (never simply the first again, on top of the part already there). */
export function freeSpot(items: readonly Pick<LayoutItem, 'x' | 'y'>[]): { x: number; y: number } {
  const r = (n: number) => Math.round(n * 100) / 100;
  const grid = (x0: number, cols: number, y0: number, rows: number) => Array.from({ length: cols * rows }, (_, n) => ({ x: r(x0 + (n % cols) * 0.16), y: r(y0 + Math.floor(n / cols) * 0.2) }));
  const spots = [...grid(0.1, 6, 0.2, 4), ...grid(0.18, 5, 0.3, 3), ...grid(0.1, 6, 0.3, 3), ...grid(0.18, 5, 0.2, 4)];
  const taken = (q: { x: number; y: number }) => items.some((it) => Math.abs(it.x - q.x) < 0.05 && Math.abs(it.y - q.y) < 0.06);
  const free = spots.find((q) => !taken(q));
  if (free) return free;
  const room = (q: { x: number; y: number }) => Math.min(...items.map((it) => Math.hypot(it.x - q.x, (it.y - q.y) * 0.7)));
  return [...spots].sort((a, b) => room(b) - room(a))[0]!;
}
export interface Route { pts: Pt[]; d: string; width: number; tag: Pt; arrow: { x: number; y: number; dx: number; dy: number } | null }
export interface Name { x: number; y: number; w: number; h: number; anchor: 'start' | 'middle'; /** the name as written on the drawing (shortened where the sheet is crowded) */ text: string; /** its model's size under it */ size: string | null }
export interface Geometry { W: number; H: number; boxes: Map<string, Box>; routes: Map<string, Route>; tees: { x: number; y: number; r: number }[]; names: Map<string, Name> }
type DrawOptions = { mode?: Mode; width?: number; height?: number; text?: number };

/** Where everything is on the sheet, in the drawing's own units: each part's box (its centre and size), each pipe's run,
 *  its number's place and its arrow. The drawing is made from this, and the phone's editor finds a finger's tap with it. */
export function layoutGeometry(layout: Layout, o: DrawOptions = {}): Geometry {
  const W = o.width ?? 1000, H = o.height ?? 700, mode: Mode = o.mode ?? 'layout';
  const k = Number(o.text) > 0 ? Number(o.text) : 1;
  const items = (Array.isArray(layout?.items) ? layout.items : []).filter((i) => mode === 'layout' || i.kind !== 'label');
  const byId = new Map(items.map((i) => [i.id, i]));
  const pos = positions(layout, mode);
  const raw = (id: string): Pt => { const p = pos.get(id)!; return { x: p.x * W, y: p.y * H }; };
  const pipes = drawnPipes(layout).filter((p) => pos.has(p.from) && pos.has(p.to));
  const boxes = new Map<string, Box>();
  for (const it of items) {
    if (!pos.has(it.id)) continue;
    const c = raw(it.id), b = boxOf(it, mode, k);
    if (it.kind === 'label') { boxes.set(it.id, { x: c.x, y: c.y, w: b.w, h: b.h, m: 1, v: 1 }); continue; }
    /* On site a part faces its neighbour on the line: the nearest part level with it that a pipe joins it to — its inlet
       towards that part when the water comes from it, its outlet when the water goes to it. */
    const near1 = pipes.flatMap((p, i) => (p.to === it.id ? [{ i, inn: true, o: raw(p.from) }] : p.from === it.id ? [{ i, inn: false, o: raw(p.to) }] : []))
      .sort((a, b) => Math.abs(a.o.y - c.y) - Math.abs(b.o.y - c.y) || Math.abs(a.o.x - c.x) - Math.abs(b.o.x - c.x) || a.i - b.i)[0];
    const m: 1 | -1 = mode === 'schematic' || !near1 ? 1 : near1.inn ? (near1.o.x <= c.x ? 1 : -1) : (near1.o.x >= c.x ? 1 : -1);
    const v: 1 | -1 = it.kind === 'gauge' && mode === 'layout' && near1 && near1.o.y < c.y - 1 ? -1 : 1;
    const q = keptOnSheet(c, b, k, W, H);
    boxes.set(it.id, { x: q.x, y: q.y, w: b.w, h: b.h, m, v });
  }
  const ends = pipes.map((p) => {
    const A = boxes.get(p.from)!, B = boxes.get(p.to)!, kb = byId.get(p.to)!.kind;
    const pa = portsOf(byId.get(p.from)!, A.w, A.h, mode, A.m, A.v), pb = portsOf(byId.get(p.to)!, B.w, B.h, mode, B.m, B.v);
    /* A drain line leaves by the part's drain connection, a softener's brine line by its valve's. */
    const via = kb === 'drain' && pa.drain ? 'd' : kb === 'brine' && (pa.brine ?? pa.drain) ? 'b' : 'o';
    const s = via === 'd' ? pa.drain! : via === 'b' ? (pa.brine ?? pa.drain)! : pa.out, e = pb.in;
    return { p, A, s, e, S: { x: A.x + s.x, y: A.y + s.y }, E: { x: B.x + e.x, y: B.y + e.y }, sk: `${p.from}|${via}`, ek: p.to, one: pb.in === pb.out };
  });
  /* A run steps across where it passes no other part: as it arrives if it can, else midway, else as it leaves. */
  const through = (b: Box, a: Pt, q: Pt, grow: number): boolean => Math.max(a.x, q.x) > b.x - b.w / 2 - grow && Math.min(a.x, q.x) < b.x + b.w / 2 + grow && Math.max(a.y, q.y) > b.y - b.h / 2 - grow && Math.min(a.y, q.y) < b.y + b.h / 2 + grow;
  const crossed = (pts: Pt[], skip: string[]): number => {
    const others = [...boxes.entries()].filter(([id, b]) => !skip.includes(id) && byId.get(id)!.kind !== 'label' && pts.slice(1).some((q, i) => through(b, pts[i]!, q, 3))).length;
    /* …and never back through the part it leaves or the part it runs to (all but the stub at that part's own port). */
    const A = boxes.get(skip[0]!), B = boxes.get(skip[1]!), last = pts.length - 2;
    const own = pts.slice(1).some((q, i) => (A && i > 0 && through(A, pts[i]!, q, -3)) || (B && i < last && through(B, pts[i]!, q, -3)));
    return others + (own ? 1 : 0);
  };
  /* Every corner on the sheet (the ends are: a part is kept clear of the edges). */
  const pad = 12 * k + 2;
  const onSheet = (pts: Pt[]): Pt[] => corners(pts.map((q, i) => (i === 0 || i === pts.length - 1 ? q : { x: Math.min(W - pad, Math.max(pad, q.x)), y: Math.min(H - pad, Math.max(pad, q.y)) })));
  const runs = ends.map((e) => {
    const dS = OUTWARD[e.s.side], out = OUTWARD[e.e.side], dE = { x: -out.x, y: -out.y }, skip = [e.p.from, e.p.to];
    const tries = (['late', 'mid', 'early'] as const).map((bend) => onSheet(orth(e.S, dS, e.E, dE, bend, e.A.w / 2 + 18))).map((pts) => ({ pts, n: crossed(pts, skip) }));
    const best = [...tries].sort((a, b) => a.n - b.n)[0]!;
    if (!best.n) return best.pts;
    /* Still through a part (a straight run with a part between its ends): round it, over or under, by the least way. */
    const P1 = { x: e.S.x + dS.x * STUB, y: e.S.y + dS.y * STUB }, P2 = { x: e.E.x - dE.x * STUB, y: e.E.y - dE.y * STUB };
    const level = dS.x !== 0 && dE.x !== 0, plumb = dS.y !== 0 && dE.y !== 0;
    const OFFS = [36, -36, 70, -70, 110, -110, 160, -160, 220, -220];
    const viaY = (off: number) => { const y = (off > 0 ? Math.max(P1.y, P2.y) : Math.min(P1.y, P2.y)) + off; return [e.S, P1, { x: P1.x, y }, { x: P2.x, y }, P2, e.E]; };
    const viaX = (off: number) => { const x = (off > 0 ? Math.max(P1.x, P2.x) : Math.min(P1.x, P2.x)) + off; return [e.S, P1, { x, y: P1.y }, { x, y: P2.y }, P2, e.E]; };
    /* Over or under for a level run, round the side for a plumb one; then the other way, and for a run that turns
       (out of a side, into a top or a foot) both. */
    const ways = level ? [...OFFS.map(viaY), ...OFFS.map(viaX)] : plumb ? [...OFFS.map(viaX), ...OFFS.map(viaY)] : OFFS.flatMap((off) => [viaY(off), viaX(off)]);
    const round = ways.map((w) => onSheet(w)).map((pts) => ({ pts, n: crossed(pts, skip) }));
    return [best, ...round].sort((a, b) => a.n - b.n)[0]!.pts;
  });
  /* A tee where runs from one outlet part ways, and where runs into one inlet meet. */
  const tees: Geometry['tees'] = [];
  const tee = (q: Pt | null, r: number) => { if (q && !tees.some((t) => dist(t, q) < 1)) tees.push({ x: q.x, y: q.y, r }); };
  for (let i = 0; i < ends.length; i += 1) for (let j = i + 1; j < ends.length; j += 1) {
    const a = ends[i]!, b = ends[j]!, r = Math.max(pipeWidth(a.p.size), pipeWidth(b.p.size)) / 2 + 2.6;
    if (a.sk === b.sk) tee(partsWays(runs[i]!, runs[j]!), r);
    if (a.ek === b.ek) tee(partsWays([...runs[i]!].reverse(), [...runs[j]!].reverse()), r);
    /* A part with one connection (a pressure tank, a gauge): the line passes, and tees to it. */
    for (const [x, y, n, o] of [[a, b, i, j], [b, a, j, i]] as const) {
      if (x.one && y.sk === `${x.ek}|o`) { const q = runs[n]![runs[n]!.length - 2], q2 = runs[o]![1]; if (q && q2 && near(q, q2) && runs[n]!.length > 2 && runs[o]!.length > 2) tee(q, r); }
    }
  }
  /* Each part's name: under it; beside a gauge's dial (its stem is the pipe); over a part with a pipe at its foot. Kept on
     the sheet, and a name that would run into the one before it a line lower. */
  const names = new Map<string, Name>();
  const atFoot = new Set(ends.filter((e) => e.s.side === 'b').map((e) => e.p.from));
  const laid: Name[] = [];
  for (const it of [...items].filter((i) => i.kind !== 'label' && boxes.has(i.id)).sort((a, b) => boxes.get(a.id)!.x - boxes.get(b.id)!.x)) {
    const b = boxes.get(it.id)!, sz = mode === 'layout' ? specOf(it) : null;
    const wide = (text: string, size: string | null) => Math.max(text.length * 15 * k * 0.5, size ? size.length * 11.5 * k * 0.5 : 0) + 6;
    /* Its model's size, else the one typed for it. */
    let size = sz?.size || (mode === 'layout' && String(it.size ?? '').trim()) || null;
    const side = it.kind === 'gauge';
    /* Over a part with a pipe at its foot, where the sheet has the room above it (without its size if that is what
       fits); else under it as every other name. */
    const fitsOver = (withSize: boolean) => b.y - b.h / 2 - 7 * k - (withSize ? 14 * k : 0) - 13 * k >= 1;
    let over = !side && atFoot.has(it.id);
    if (over && !fitsOver(!!size)) { if (size && fitsOver(false)) size = null; else over = false; }
    const full = partName(it), w = wide(full, size), h = (size ? 30 : 16) * k;
    const nm: Name = side ? { x: Math.min(W - w - 2, b.x + b.w / 2 + 5), y: b.y - b.v * (b.h / 2 - 13.5) + 5 * k, w, h, anchor: 'start', text: full, size: null }
      : { x: Math.min(W - w / 2 - 2, Math.max(w / 2 + 2, b.x)), y: over ? b.y - b.h / 2 - 7 * k - (size ? 14 * k : 0) : b.y + b.h / 2 + 15 * k, w, h, anchor: 'middle', text: full, size };
    const x0 = (n: Name) => (n.anchor === 'start' ? n.x : n.x - n.w / 2);
    /* On another name, or off the foot of the sheet (the list starts there). */
    const hits = (n: Name) => (!over && n.y + n.h - 13 * k > H - 3) || (over && n.y - 13 * k < 1) || laid.some((o) => x0(n) < x0(o) + o.w && x0(o) < x0(n) + n.w && n.y - 13 * k < o.y - 13 * k + o.h && o.y - 13 * k < n.y - 13 * k + n.h);
    if (!side) {
      const y0 = nm.y, dy = (over ? -1 : 1) * 16 * k;
      const fit = () => { nm.w = wide(nm.text, nm.size); nm.x = Math.min(W - nm.w / 2 - 2, Math.max(nm.w / 2 + 2, b.x)); };
      /* On another part's picture (not its own). */
      const onPart = (n: Name) => [...boxes.entries()].some(([id, o]) => id !== it.id && byId.get(id)!.kind !== 'label' && x0(n) < o.x + o.w / 2 && o.x - o.w / 2 < x0(n) + n.w && n.y - 13 * k < o.y + o.h / 2 && o.y - o.h / 2 < n.y - 13 * k + n.h);
      const lower = (from: number, steps: number, clear = false): boolean => { for (let n = 0; n <= steps; n += 1) { nm.y = from + n * dy; if (!hits(nm) && !(clear && onPart(nm))) return true; } return false; };
      /* Where it is on no other name and no other part, a line or three lower if need be; failing that, on no other
         name: a line or three lower; then without its size (the list under the drawing has every part in full); then
         shortened in its own place; and if it is still on another name, lower again as it is. */
      if (!lower(y0, 3, true) && !lower(y0, 3)) {
        const bare = over && size ? y0 + 14 * k : y0;
        nm.size = null; nm.h = 16 * k; fit();
        if (!lower(bare, 5)) {
          nm.y = bare;
          while (hits(nm) && nm.text.length > 5) { nm.text = `${nm.text.replace(/…$/, '').slice(0, -2).trimEnd()}…`; fit(); }
          if (hits(nm) && !lower(bare, 7)) nm.y = bare;
        }
      }
    }
    laid.push(nm);
    names.set(it.id, nm);
  }
  const routes = new Map<string, Route>();
  const tags: Pt[] = [];
  const onName = (q: Pt) => laid.some((n) => { const x = n.anchor === 'start' ? n.x : n.x - n.w / 2; return q.x > x - 12 * k && q.x < x + n.w + 12 * k && q.y > n.y - 13 * k - 12 * k && q.y < n.y - 13 * k + n.h + 12 * k; });
  const inBox = (q: Pt) => onName(q) || [...boxes.values()].some((b) => Math.abs(q.x - b.x) < b.w / 2 + 4 && Math.abs(q.y - b.y) < b.h / 2 + 4);
  ends.forEach((e, n) => {
    const pts = runs[n]!;
    /* Its number in the middle of its longest leg (moved along, or to another leg, when a number, a tee or a part is there). */
    const legs = pts.slice(1).map((b, i) => ({ a: pts[i]!, b, len: dist(pts[i]!, b), i })).filter((l) => l.len >= 1).sort((x, y) => y.len - x.len || x.i - y.i);
    const spots = legs.flatMap((l) => [0.5, 0.3, 0.7].map((t) => ({ l, t, q: { x: l.a.x + (l.b.x - l.a.x) * t, y: l.a.y + (l.b.y - l.a.y) * t } })));
    const free = (q: Pt) => tags.every((t) => dist(t, q) >= 27 * k) && tees.every((t) => dist(t, q) >= 12 * k + 8);
    const spot = spots.find((s) => free(s.q) && !inBox(s.q)) ?? spots.find((s) => free(s.q)) ?? spots[0] ?? null;
    const tag = spot ? spot.q : e.S;
    tags.push(tag);
    /* Its arrow beyond the number on the same leg where there is room, else on its next longest leg. */
    let arrow: Route['arrow'] = null;
    if (spot) {
      const half = 12 * k, u = { x: (spot.l.b.x - spot.l.a.x) / spot.l.len, y: (spot.l.b.y - spot.l.a.y) / spot.l.len };
      const after = spot.l.len * (1 - spot.t), before = spot.l.len * spot.t;
      if (after >= half + 18) arrow = { x: tag.x + u.x * (half + after) / 2, y: tag.y + u.y * (half + after) / 2, dx: u.x, dy: u.y };
      else if (before >= half + 18) arrow = { x: tag.x - u.x * (half + before) / 2, y: tag.y - u.y * (half + before) / 2, dx: u.x, dy: u.y };
      else {
        const l = legs.find((x) => x.i !== spot.l.i && x.len >= 30);
        if (l) arrow = { x: (l.a.x + l.b.x) / 2, y: (l.a.y + l.b.y) / 2, dx: (l.b.x - l.a.x) / l.len, dy: (l.b.y - l.a.y) / l.len };
      }
      /* A run too short for both: the arrow on the pipe, the number beside it (over a level leg, right of a plumb one;
         the other side when that one is taken). */
      if (!arrow && spot.l.len >= 16) {
        const mid = { x: (spot.l.a.x + spot.l.b.x) / 2, y: (spot.l.a.y + spot.l.b.y) / 2 }, off = half + pipeWidth(e.p.size) / 2 + 4;
        const beside = [{ x: mid.x - u.y * off, y: mid.y + u.x * off }, { x: mid.x + u.y * off, y: mid.y - u.x * off }]
          .sort((a, b) => (Math.abs(u.x) > 0.5 ? a.y - b.y : b.x - a.x))
          .find((q) => q.x > half + 2 && q.x < W - half - 2 && q.y > half + 2 && q.y < H - half - 2 && !inBox(q) && tags.slice(0, -1).every((t) => dist(t, q) >= 25 * k));
        if (beside) { tags[tags.length - 1] = beside; routes.set(e.p.id, { pts, d: runPath(pts), width: pipeWidth(e.p.size), tag: beside, arrow: { x: mid.x, y: mid.y, dx: u.x, dy: u.y } }); return; }
      }
    }
    routes.set(e.p.id, { pts, d: runPath(pts), width: pipeWidth(e.p.size), tag, arrow });
  });
  return { W, H, boxes, routes, tees, names };
}
/** A pipe's run (its corners), and where its number sits. */
export const pipeRoute = (layout: Layout, pipeId: string, o: DrawOptions = {}): Pt[] | null => layoutGeometry(layout, o).routes.get(pipeId)?.pts ?? null;
export const pipeTagAt = (layout: Layout, pipeId: string, o: DrawOptions = {}): Pt | null => layoutGeometry(layout, o).routes.get(pipeId)?.tag ?? null;

/* ── What goes with a part ── */
/** One thing a part needs with it. `kind`: it is a part of the drawing (then `have` says whether it is there, joined);
 *  without one it is something to bring (salt, a chemical, three-phase power). `usual`: most have it, not all. */
export interface Need { words: string; kind?: LayoutKind; spec?: string | null; have?: boolean; usual?: boolean }
export interface PartNeeds { item: string; name: string; needs: Need[]; /** where the pairing comes from */ ref: string }
/* What the water passes before a part, and after it. */
function reach(items: LayoutItem[], pipes: Pipe[], from: string, dir: 'down' | 'up', through?: (it: LayoutItem) => boolean): LayoutItem[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const seen = new Set<string>([from]), todo = [from];
  while (todo.length) {
    const id = todo.pop()!;
    if (id !== from && through && !through(byId.get(id)!)) continue;
    for (const p of pipes) { const next = dir === 'down' ? (p.from === id ? p.to : null) : (p.to === id ? p.from : null); if (next && !seen.has(next) && byId.has(next)) { seen.add(next); todo.push(next); } }
  }
  seen.delete(from);
  return items.filter((i) => seen.has(i.id));
}
const FITTING = (it: LayoutItem): boolean => it.kind === 'valve' || it.kind === 'nrv' || it.kind === 'gauge';
/**
 * What each vessel and plant on the drawing needs with it (the owner, 12 November: "the necessary accessories and
 * equipment are also listed and attached"), from the Ops price book's own pairings: a softener its brine tank (by the
 * vessel's size) and salt; a DMI-65 vessel the dosing kit (pump, tank, chlorine powder); an RO plant, most of them, a
 * dosing pump and tank; and a line to a drain for whatever is backwashed, regenerated or rejects water.
 */
export function layoutNeeds(layout: Layout | null | undefined): PartNeeds[] {
  const items = (Array.isArray(layout?.items) ? layout!.items : []).filter((i) => i.kind !== 'label');
  const pipes = drawnPipes(layout);
  const kindOf = new Map(items.map((i) => [i.id, i.kind]));
  const joins = (id: string, kind: LayoutKind) => pipes.some((p) => (p.from === id && kindOf.get(p.to) === kind) || (p.to === id && kindOf.get(p.from) === kind));
  /* Its drain line: straight to a drain, or through a valve on the way. */
  const drains = (id: string) => reach(items, pipes, id, 'down', FITTING).some((x) => x.kind === 'drain');
  /* A dosing set doses the part it is joined to, else the first part after it that takes dosing (a DMI-65 vessel, an RO
     plant): one set is never counted for two. */
  const takesDosing = (x: LayoutItem) => (x.kind === 'frp' && mediaOf(x)?.key === 'dmi65') || x.kind === 'roplant';
  const byId = new Map(items.map((i) => [i.id, i]));
  const dosedIds = new Set<string>();
  for (const d of items) {
    if (d.kind !== 'dosing') continue;
    const beside = pipes.map((p) => (p.from === d.id ? byId.get(p.to) : p.to === d.id ? byId.get(p.from) : undefined)).find((x) => x && takesDosing(x));
    if (beside) { dosedIds.add(beside.id); continue; }
    const seen = new Set<string>([d.id]), todo = [d.id];
    for (let found = false; todo.length && !found;) {
      const id = todo.shift()!;
      for (const p of pipes) {
        const nx = p.from === id ? byId.get(p.to) : undefined;
        if (!nx || seen.has(nx.id)) continue;
        seen.add(nx.id);
        if (takesDosing(nx)) { dosedIds.add(nx.id); found = true; break; }
        todo.push(nx.id);
      }
    }
  }
  const dosed = (id: string) => dosedIds.has(id);
  const out: PartNeeds[] = [];
  for (const it of items) {
    const name = partName(it);
    if (it.kind === 'frp') {
      const md = mediaOf(it);
      if (!md) continue;
      const drain: Need[] = md.backwash ? [{ words: 'Drain line', kind: 'drain', have: drains(it.id) }] : [];
      if (md.key === 'softener') {
        const spec = brineFor(it.spec), L = own(BRINE_FOR, vesselCode(it.spec));
        out.push({ item: it.id, name, needs: [{ words: `Brine tank${L ? ` ${L} L` : ''}`, kind: 'brine', spec, have: joins(it.id, 'brine') }, { words: 'Salt, 25 kg bag' }, ...drain], ref: 'Ops price book: a softener with its brine tank and salt' });
      } else if (md.key === 'dmi65') {
        out.push({ item: it.id, name, needs: [{ words: 'Dosing pump and tank', kind: 'dosing', have: dosed(it.id) }, { words: 'Chlorine powder' }, ...drain], ref: 'Ops price book: DMI-65 pairs with the dosing kit' });
      } else if (drain.length) out.push({ item: it.id, name, needs: drain, ref: 'Fleck 5600 and Clack WS1 manuals' });
    }
    if (it.kind === 'roplant') {
      const pl = specOf(it)?.plant;
      out.push({ item: it.id, name, needs: [{ words: 'Dosing pump and tank', kind: 'dosing', have: dosed(it.id), usual: true }, { words: 'Antiscalant' },
        { words: 'Reject line to a drain', kind: 'drain', have: drains(it.id) }, ...(pl?.phase3 ? [{ words: 'Three-phase power' }] : [])], ref: 'Puriflow: most RO plants are paired with a dosing pump and tank' });
    }
  }
  return out;
}
/**
 * The layout with what `itemId` needs put beside it and joined to it (the brine tank of its vessel's size on a ⅜ in
 * brine line, the dosing set's tube into its feed, its line to a drain), each only when it is not there yet: asked a
 * second time it adds nothing. Lengths are never given; they are measured on site.
 */
export function withCompanions(layout: Layout, itemId: string): { layout: Layout; added: string[]; /** what it needs that the layout has no room left for */ left: string[] } {
  const items = Array.isArray(layout?.items) ? [...layout.items] : [], pipes = Array.isArray(layout?.pipes) ? [...layout.pipes] : [];
  const it = items.find((i) => i.id === itemId), need = it ? layoutNeeds({ ...layout, items, pipes }).find((n) => n.item === itemId) : undefined;
  if (!it || !need) return { layout, added: [], left: [] };
  const ids = new Set<string>([...items.map((i) => i.id), ...pipes.map((p) => p.id)]);
  const fresh = (pre: string): string => { let n = 1; while (ids.has(`${pre}${n}`)) n += 1; ids.add(`${pre}${n}`); return `${pre}${n}`; };
  const b = boxOf(it, 'layout', 1);
  /* The side its water leaves by: its brine tank stands there, its dosing set on the side the water comes from. */
  const next = pipes.map((p) => (p.from === it.id ? items.find((i) => i.id === p.to) : undefined)).find((o) => o && o.kind !== 'drain' && o.kind !== 'brine');
  const dir = next && next.x < it.x ? -1 : 1;
  const r4 = (n: number) => Math.round(Math.min(0.96, Math.max(0.04, n)) * 10000) / 10000;
  /* As drawn: at the office's size of words and at the phone's, where a part near the edge is kept further in. */
  const W = 1000, H = 700, SIZES = [1, 2.2] as const;
  const drawn = (o: { x: number; y: number }, ob: { w: number; h: number }, k: number): Pt => keptOnSheet({ x: o.x * W, y: o.y * H }, ob, k, W, H);
  /* The room a part's name takes, under it or over it (two lines where its size is written). */
  const nameRoom = (o: Pick<LayoutItem, 'kind' | 'spec' | 'size'>, k: number): number => ((specOf(o)?.size || String(o.size ?? '').trim()) ? 36 : 22) * k + 6;
  const place = (dx: number, dy: number, nb: { w: number; h: number }, nw: Pick<LayoutItem, 'kind' | 'spec'>): { x: number; y: number } => {
    const solid = items.filter((o) => o.kind !== 'label').map((o) => ({ o, ob: boxOf(o, 'layout', 1) }));
    /* Beside a part, or far enough over or under it that neither stands on the other's name (one name may be under
       its part and the other over its own: room for both). */
    const clear = (x: number, y: number): boolean => SIZES.every((k) => { const q = drawn({ x, y }, nb, k), qn = nameRoom(nw, k);
      return solid.every(({ o, ob }) => { const c = drawn(o, ob, k), on = nameRoom(o, k);
        if (Math.abs(c.x - q.x) >= (ob.w + nb.w) / 2 + 10) return true;
        const gap = Math.abs(c.y - q.y) - (ob.h + nb.h) / 2;
        return gap >= on + qn; }); });
    /* Whether the way from the part to that spot passes another part (its tube would run through it). */
    const blocked = (x: number, y: number): boolean => { const a = drawn(it, b, 1), q = drawn({ x, y }, nb, 1);
      return solid.some(({ o, ob }) => { if (o.id === it.id) return false; const c = drawn(o, ob, 1);
        return Math.max(a.x, q.x) > c.x - ob.w / 2 && Math.min(a.x, q.x) < c.x + ob.w / 2 && Math.max(a.y, q.y) > c.y - ob.h / 2 && Math.min(a.y, q.y) < c.y + ob.h / 2; }); };
    const x0 = r4(it.x + dx / W), y0 = r4(it.y + dy / H);
    if (clear(x0, y0) && !blocked(x0, y0)) return { x: x0, y: y0 };
    /* The nearest spot that is clear of every part: first one the way to which passes no part, else any. */
    const spots: { x: number; y: number; far: number }[] = [];
    for (let gx = 4; gx <= 96; gx += 4) for (let gy = 6; gy <= 94; gy += 4) { const x = gx / 100, y = gy / 100; if (clear(x, y)) spots.push({ x, y, far: Math.hypot((x - x0) * W, (y - y0) * H) }); }
    spots.sort((p, q) => p.far - q.far || p.y - q.y || p.x - q.x);
    const spot = spots.find((p) => !blocked(p.x, p.y)) ?? spots[0];
    return spot ? { x: spot.x, y: spot.y } : { x: x0, y: y0 };
  };
  const added: string[] = [], left: string[] = [];
  for (const n of need.needs) {
    if (!n.kind || n.have !== false) continue;
    /* One part and one pipe each; where the layout is full, said and not added (the Ops API refuses a longer one). */
    if (items.length + 1 > LAYOUT_MAX.items || pipes.length + 1 > LAYOUT_MAX.pipes) { left.push(n.words); continue; }
    /* (Never a letter R before a number: a drawing's text is checked for prices.) */
    const id = fresh(n.kind === 'brine' ? 'bt' : n.kind === 'dosing' ? 'ds' : 'dn');
    const nb = boxOf({ id, kind: n.kind, x: 0, y: 0, spec: n.spec ?? null }, 'layout', 1);
    if (n.kind === 'brine') {
      items.push({ id, kind: 'brine', ...place(dir * Math.max(b.w / 2 + nb.w / 2 + 22, 130), (b.h - nb.h) / 2, nb, { kind: 'brine', spec: n.spec ?? null }), ...(n.spec ? { spec: n.spec } : {}) });
      pipes.push({ id: fresh('j'), from: it.id, to: id, size: '3/8 in', type: 'PE tubing' });
    } else if (n.kind === 'dosing') {
      items.push({ id, kind: 'dosing', ...place(-dir * Math.max(b.w / 2 + nb.w / 2 + 34, 140), (b.h - nb.h) / 2, nb, { kind: 'dosing' }) });
      pipes.push({ id: fresh('j'), from: id, to: it.id, type: 'PE tubing' });
    } else {
      items.push({ id, kind: 'drain', ...(it.kind === 'roplant' ? place(dir * (b.w / 2 - NZ - 11), b.h / 2 + 130, nb, { kind: 'drain' }) : place(-dir * 60, b.h / 2 + 130, nb, { kind: 'drain' })) });
      pipes.push({ id: fresh('j'), from: it.id, to: id, ...(it.kind === 'frp' ? { size: '1/2 in' } : {}) });
    }
    added.push(id);
  }
  return added.length ? { layout: { ...layout, items, pipes }, added, left } : { layout, added, left };
}

/**
 * The layout with one part changed as the editor's fields change it (its kind, its model, what it holds), and what
 * follows from the change: a vessel whose media is chosen, or a part made an RO plant, is given what goes with it
 * (withCompanions); a softener whose size changes has its brine tank changed to that size's, when the tank was the one
 * its old size takes (a tank a person chose otherwise is left, and asked about by the checks).
 */
export function withPart(layout: Layout, next: LayoutItem): Layout {
  const was = (Array.isArray(layout?.items) ? layout.items : []).find((x) => x.id === next.id);
  if (!was) return layout;
  let out: Layout = { ...layout, items: layout.items.map((x) => (x.id === next.id ? next : x)) };
  if (next.kind === 'frp' && (next.spec ?? null) !== (was.spec ?? null)) {
    const fit = brineFor(next.spec), old = brineFor(was.spec);
    const mine = (x: LayoutItem) => x.kind === 'brine' && (x.spec ?? null) === old && out.pipes.some((p) => (p.from === next.id && p.to === x.id) || (p.to === next.id && p.from === x.id));
    if (fit) out = { ...out, items: out.items.map((x) => (mine(x) ? { ...x, spec: fit } : x)) };
  }
  if ((next.media ?? null) !== (was.media ?? null) || next.kind !== was.kind) {
    /* What was put beside it for what it was, and is not needed for what it is now, goes with the change: only a part
       this drawing attached by itself (never one a person drew), and only while it is joined to nothing else. */
    const kinds = (l: Layout): Set<LayoutKind> => new Set((layoutNeeds(l).find((n) => n.item === next.id)?.needs ?? []).flatMap((n) => (n.kind ? [n.kind] : [])));
    const gone = [...kinds(layout)].filter((k) => !kinds(out).has(k));
    const drop = new Set(out.items.filter((x) => gone.includes(x.kind) && ATTACHED.test(x.id)
      && out.pipes.some((p) => (p.from === next.id && p.to === x.id) || (p.to === next.id && p.from === x.id))
      && out.pipes.every((p) => (p.from !== x.id && p.to !== x.id) || p.from === next.id || p.to === next.id)).map((x) => x.id));
    if (drop.size) out = { ...out, items: out.items.filter((x) => !drop.has(x.id)), pipes: out.pipes.filter((p) => !drop.has(p.from) && !drop.has(p.to)) };
  }
  if ((next.media ?? null) !== (was.media ?? null) || (next.kind === 'roplant' && was.kind !== 'roplant')) out = withCompanions(out, next.id).layout;
  return out;
}
/* The ids withCompanions gives what it attaches (a brine tank, a dosing set, a drain). */
const ATTACHED = /^(bt|ds|dn)\d+$/;

/* ── Site works: what protects the parts, what is dug and what is drilled, worked out from the drawing ── */
/** The room a suggested roof or enclosure allows, in mm: between parts, past each end, above the tallest. Puriflow's own
 *  working figures (no standard gives them): the size is a suggestion, and one the technician writes replaces it. */
export const COVER_ROOM = { between: 300, past: 300, above: 500 } as const;
/** A part's real size as it stands (mm across, mm tall, and whether it is round), where its model's or a typed size is on file. */
function realBox(it: LayoutItem): { w: number; h: number; round: boolean } | null {
  const sp = specOf(it), mm = sp ? [sp.w, sp.h] as const : typedDims(it.size);
  if (!mm) return null;
  switch (it.kind) {
    /* With its control valve on top (178 to 187 mm by the Fleck 5600 and Clack WS1 sheets). */
    case 'frp': return { w: mm[0], h: mm[1] + 180, round: true };
    case 'tank': case 'brine': case 'dosing': return { w: mm[0], h: mm[1], round: true };
    case 'bb20': return { w: mm[0] * rowOf(it).n, h: mm[1], round: false };
    /* A UV chamber lies along the wall. */
    case 'uv': return { w: Math.max(mm[0], mm[1]), h: Math.min(mm[0], mm[1]), round: false };
    case 'cartridge': case 'roplant': case 'other': return { w: mm[0], h: mm[1], round: false };
    default: return null;
  }
}
const up50 = (n: number): number => Math.ceil(n / 50) * 50;
/** A number that is one, above nothing and within reason; else 0 (a length of "1e999" is no length). */
const real = (v: unknown, most = 1e7): number => { const n = Number(v); return Number.isFinite(n) && n > 0 && n <= most ? n : 0; };
/** A trench's depth in mm as it was written: a figure of 5 or under is metres (0.6 is 600 mm), so no depth is ever past
 *  the 5 000 mm the box takes; above 5 it is millimetres as typed. */
export const depthMm = (v: unknown): number => { const n = real(v, 5000); return n > 0 && n <= 5 ? Math.round(n * 1000) : Math.round(n); };
const coversOf = (layout: Layout | null | undefined): Cover[] => (Array.isArray(layout?.covers) ? layout!.covers! : []).filter((c) => c && own(COVER_WORDS, c.kind) && Array.isArray(c.over));
const isShelter = (c: Cover): boolean => c.kind === 'roof' || c.kind === 'box';
/** The roof or enclosure a part stands under, if any; whether a vessel has its own cover, or its valve its weather cover. */
export const shelterOf = (layout: Layout | null | undefined, itemId: string): Cover | null => coversOf(layout).find((c) => isShelter(c) && c.over.includes(itemId)) ?? null;
export const hasOwnCover = (layout: Layout | null | undefined, itemId: string, kind: 'jacket' | 'valve'): boolean => coversOf(layout).some((c) => c.kind === kind && c.over.includes(itemId));
/** A layout's roofs and enclosures, each named for a list to choose from ("Roof or shade 1"). */
export function sheltersOf(layout: Layout | null | undefined): { id: string; words: string }[] {
  const n: Partial<Record<CoverKind, number>> = {};
  return coversOf(layout).filter(isShelter).map((c) => { n[c.kind] = (n[c.kind] ?? 0) + 1; return { id: c.id, words: String(c.label ?? '').trim() || `${COVER_WORDS[c.kind]} ${n[c.kind]}` }; });
}
/** The most covers a layout holds (the Ops API refuses more). */
export const COVERS_MAX = 20;
/** A layout's covers without the parts that are no longer there, and without a cover left over nothing. */
export function tidyCovers(layout: Layout): Layout {
  if (!Array.isArray(layout?.covers)) return layout;
  const known = new Set((layout.items ?? []).map((i) => i.id));
  return { ...layout, covers: coversOf(layout).map((c) => ({ ...c, over: [...new Set(c.over)].filter((id) => known.has(id)) })).filter((c) => c.over.length) };
}
/**
 * A part put under a roof or an enclosure (`under`: one there already by its id, "new-roof", "new-box", or null for
 * none); given or relieved of its own cover (`own`: a vessel's cover, its valve's weather cover); or the size written for
 * the roof or enclosure it stands under (`size`).
 */
export function withCover(layout: Layout, itemId: string, to: { under: string | null } | { own: 'jacket' | 'valve'; on: boolean } | { size: string | null }): Layout {
  if (!(layout?.items ?? []).some((i) => i.id === itemId)) return layout;
  let covers = coversOf(layout).map((c) => ({ ...c, over: [...c.over] }));
  const fresh = (): string => { let n = 1; while (covers.some((c) => c.id === `c${n}`)) n += 1; return `c${n}`; };
  const room = () => covers.filter((c) => c.over.length).length < COVERS_MAX;
  if ('under' in to) {
    for (const c of covers) if (isShelter(c)) c.over = c.over.filter((id) => id !== itemId);
    if (to.under === 'new-roof' || to.under === 'new-box') { if (room()) covers.push({ id: fresh(), kind: to.under === 'new-roof' ? 'roof' : 'box', over: [itemId] }); }
    else if (to.under) covers.find((c) => c.id === to.under && isShelter(c))?.over.push(itemId);
  } else if ('own' in to) {
    for (const c of covers) if (c.kind === to.own) c.over = c.over.filter((id) => id !== itemId);
    /* Every vessel with its own cover is on one list of that kind: ten vessels are two covers, never twenty. */
    const same = covers.find((c) => c.kind === to.own && c.over.length);
    if (to.on && same) same.over.push(itemId);
    else if (to.on && room()) covers.push({ id: fresh(), kind: to.own, over: [itemId] });
  } else {
    covers = covers.map((c) => (isShelter(c) && c.over.includes(itemId) ? { ...c, size: to.size ? String(to.size).slice(0, 40) : null } : c));
  }
  return tidyCovers({ ...layout, covers });
}
/** A line of "What is needed" that is a site work (a roof, a cover, a trench, a hole): the drawing's own ("work-roof:c1")
 *  or one picked with no drawing ("work-pick-…"). Labour or bought for the job: never taken off a shelf. */
export const isWorkLine = (id: unknown): boolean => String(id ?? '').startsWith('work-');
export const WORK_PICK = 'work-pick-';
/** Site works a technician may add as a line with no drawing behind it, each with the unit it is counted in. */
export const WORK_PICKS: readonly (readonly [words: string, unit: string])[] = [['Roof or shade', 'each'], ['Enclosure', 'each'], ['Vessel cover', 'each'], ['Valve weather cover', 'each'], ['Trench (digging)', 'm'], ['Hole through a wall (drilling)', 'each'], ['Concrete base', 'each']];
export interface SiteWork { key: string; /** its line's id under "What is needed": its own, never another work's */ id: string; kind: CoverKind | 'trench' | 'holes'; words: string;
  /** the same as a line for "What is needed" */ line: { name: string; qty: number; unit: string };
  /** how a suggested size was reached */ how?: string; items?: string[]; pipes?: string[] }
/**
 * The site works a drawing calls for, each worded for the office and ready as a line to quote and buy from: a roof or an
 * enclosure with its size (the one written, else suggested from the real sizes of the parts under it), each vessel's cover
 * and valve weather cover, the trench for the buried pipes by the metre, and the holes through walls by pipe size.
 */
/** A short mark made from all of a text (the same text, the same mark). */
const mark36 = (s: string): string => { let h = 5381; for (let i = 0; i < s.length; i += 1) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(36); };
/** A name for a line of "What is needed": one run of words with no space at either end, within the 200 the office keeps.
 *  (The office trims a name it is sent: the phone's copy and the office's must read the same.) */
const lineName = (s: string): string => s.replace(/\s+/g, ' ').trim().slice(0, 200).trim();
/** `head`, the names and `tail` within those 200: every name while they fit, else the first few and how many more, so
 *  what comes last (a roof's size) is never cut off. */
const namedWithin = (head: string, names: string[], tail: string): string => {
  const room = 200 - head.length - tail.length;
  let shown = names.join(', ');
  for (let k = names.length - 1; shown.length > room && k >= 1; k -= 1) shown = `${names.slice(0, k).join(', ')} and ${names.length - k} more`;
  if (shown.length > room) shown = `${names.length} part${names.length === 1 ? '' : 's'}`;
  return lineName(`${head}${shown}${tail}`);
};
/** A site work's line id from its key, within the 60 characters the office keeps: a long one ends in a mark made from all of it. */
const workLineId = (key: string): string => {
  const id = `work-${key}`.replace(/[^A-Za-z0-9:._-]/g, '-');
  return id.length <= 60 ? id : `${id.slice(0, 52)}-${mark36(id)}`;
};
export function layoutWorks(layout: Layout | null | undefined): SiteWork[] {
  const items = (Array.isArray(layout?.items) ? layout!.items : []).filter((i) => i.kind !== 'label');
  const byId = new Map(items.map((i) => [i.id, i]));
  const pipes = drawnPipes(layout);
  const out: Omit<SiteWork, 'id'>[] = [];
  let hoods = 0; const hooded: string[] = [], jacketed: string[] = [];
  coversOf(layout).forEach((c0, n) => {
    /* (A cover sent with no name of its own is known by its place in the list.) */
    const c = { ...c0, id: String(c0.id ?? '').trim() || `n${n + 1}` };
    const parts = [...new Set(c.over)].map((id) => byId.get(id)).filter((x): x is LayoutItem => !!x);
    if (!parts.length) return;
    const title = String(c.label ?? '').trim() || COVER_WORDS[c.kind], typed = String(c.size ?? '').trim();
    if (c.kind === 'roof' || c.kind === 'box') {
      const names = parts.map(partName);
      const boxes = parts.map(realBox), known = boxes.every((b) => !!b) ? boxes as NonNullable<ReturnType<typeof realBox>>[] : null;
      const long = known ? up50(known.reduce((n, b) => n + b.w, 0) + COVER_ROOM.between * (known.length - 1) + 2 * COVER_ROOM.past) : 0;
      const clear = known ? up50(Math.max(...known.map((b) => b.h)) + COVER_ROOM.above) : 0;
      const deep = known && known.every((b) => b.round) ? up50(Math.max(...known.map((b) => b.w)) + 2 * COVER_ROOM.past) : 0;
      const size = typed || (known ? `about ${mmw(long)} mm long${deep ? `, ${mmw(deep)} mm deep` : ''}, ${mmw(clear)} mm clear under it` : 'size to be measured on site');
      out.push({ key: `${c.kind}:${c.id}`, kind: c.kind, words: `${title} ${c.kind === 'roof' ? 'over' : 'round'} ${names.join(', ')}: ${size}`, line: { name: namedWithin(`${title} (`, names, `): ${size}`), qty: 1, unit: 'each' },
        ...(!typed && known ? { how: `The parts side by side, ${COVER_ROOM.between} mm between them, ${COVER_ROOM.past} mm past each end, ${COVER_ROOM.above} mm above the tallest` } : {}), items: parts.map((x) => x.id) });
    } else if (c.kind === 'jacket') {
      /* A vessel's cover is known by its vessel (the list it is on may be made again): one each, however many lists name it. */
      for (const v of parts.filter((x) => x.kind === 'frp' || x.kind === 'tank')) {
        if (jacketed.includes(v.id)) continue;
        jacketed.push(v.id);
        const what = typed || specOf(v)?.words || String(v.size ?? '').trim() || partName(v);
        out.push({ key: `jacket:${v.id}`, kind: 'jacket', words: `${title} for ${partName(v)}: ${what}`, line: { name: lineName(`${title}: ${what}`), qty: 1, unit: 'each' }, items: [v.id] });
      }
    } else for (const v of parts.filter((x) => x.kind === 'frp')) if (!hooded.includes(v.id)) { hoods += 1; hooded.push(v.id); }
  });
  if (hoods) out.push({ key: 'valve', kind: 'valve', words: `${COVER_WORDS.valve} × ${hoods}`, line: { name: COVER_WORDS.valve, qty: hoods, unit: 'each' }, items: hooded });
  /* The trench: every buried pipe's length, to the half metre above; its depth where one was given. */
  const dug = pipes.filter((p) => p.buried === true);
  if (dug.length) {
    const mm = dug.reduce((n, p) => n + real(p.mm), 0), unsized = dug.filter((p) => !real(p.mm)).length;
    const m = Math.ceil(mm / 500) / 2;
    const depths = [...new Set(dug.map((p) => depthMm(p.depth)).filter((d) => d > 0))].sort((a, b) => a - b);
    /* (Each as the office keeps it, trimmed: the trench reads the same from the phone's copy and the office's.) */
    const kinds = [...new Set(dug.map((p) => [p.size, p.type].map((v) => String(v ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean).join(' ')).filter(Boolean))];
    const head = `Trench for buried pipe: ${m ? `${f(m)} m` : 'length to be measured'}`;
    const tail = `${depths.length ? `, ${depths.map((d) => mmw(d)).join(' and ')} mm deep` : ''}${unsized && m ? ` · ${unsized} more with no length` : ''}`;
    out.push({ key: 'trench', kind: 'trench', words: `${head}${kinds.length ? ` (${kinds.join(', ')})` : ''}${tail}`,
      line: { name: kinds.length ? namedWithin(`${head} (`, kinds, `)${tail}`) : lineName(`${head}${tail}`), qty: m || 1, unit: m ? 'm' : 'each' }, pipes: dug.map((p) => p.id) });
  }
  /* The holes through walls, by the pipe that passes: one size however it was written ("1-1/4 in", "1 1/4 in"), named as
     it was written first. */
  const bySize = new Map<string, { size: string; n: number; ids: string[] }>();
  for (const p of pipes) {
    const n = Math.max(0, Math.min(9, Math.round(Number(p.walls) || 0)));
    if (!n) continue;
    const size = sizeKey(p.size), k = size.replace(/[^a-z0-9.]+/g, '-').replace(/^-|-$/g, '');
    const row = bySize.get(k) ?? { size, n: 0, ids: [] };
    row.n += n; row.ids.push(p.id); bySize.set(k, row);
  }
  for (const [k, row] of bySize) out.push({ key: `holes:${k}`, kind: 'holes', words: `Hole through a wall for ${row.size ? `${row.size} ` : ''}pipe × ${row.n}`, line: { name: lineName(`Hole through a wall for ${row.size ? `${row.size} ` : ''}pipe`), qty: row.n, unit: 'each' }, pipes: row.ids });
  /* Each its own line id: two works are never one line (two covers sent with one name, two long keys cut alike). */
  const taken = new Set<string>();
  return out.map((w) => {
    let id = workLineId(w.key);
    for (let n = 2; taken.has(id); n += 1) id = workLineId(`${w.key}.${n}`);
    taken.add(id);
    return { ...w, id };
  });
}

/** What a line of "What is needed" carries, as far as the drawing's site works go. */
export interface WorkLineLike { id: string; name: string; qty?: number; unit?: string | null; productId?: string | null;
  /** the drawing's figure this line was last brought up to date with (a short mark; see `worksAgainst`) */ drawn?: string | null }
/** A site work's figure in the drawing as a short mark kept on its line: a change in the drawing is told from a change
 *  the technician made to the line. */
const workMark = (w: SiteWork): string => `${mark36(w.line.name)}~${w.line.qty}~${w.line.unit}`;
/**
 * The drawing's site works against "What is needed": those with no line yet; those whose drawing has changed since their
 * line was last brought up to date (its count as well as its words); the drawing's lines it no longer calls for; and the
 * lines as one press leaves them. A figure the technician changed on a line stays until the drawing changes that very
 * figure; a line matched to a product keeps the product's name. A line picked with no drawing behind it ("work-pick-…")
 * and every typed line are never touched.
 */
export function worksAgainst<L extends WorkLineLike>(lines: readonly L[], works: readonly SiteWork[]): { missing: SiteWork[]; changed: SiteWork[]; gone: L[]; lines: L[] } {
  const byId = new Map(works.map((w) => [w.id, w]));
  const have = new Map(lines.map((l) => [l.id, l]));
  const markOf = (l: L): string => String(l.drawn ?? '').trim();
  /* A line with no mark (one an older build made) is read by its own figures. */
  const differs = (l: L, w: SiteWork): boolean => (markOf(l) ? markOf(l) !== workMark(w)
    : (!l.productId && String(l.name ?? '').trim() !== w.line.name) || Number(l.qty ?? 0) !== w.line.qty || String(l.unit ?? '').trim() !== w.line.unit);
  const missing = works.filter((w) => !have.has(w.id));
  const changed = works.filter((w) => { const l = have.get(w.id); return !!l && differs(l, w); });
  const gone = lines.filter((l) => isWorkLine(l.id) && !String(l.id).startsWith(WORK_PICK) && !byId.has(l.id));
  const upTo = (l: L, w: SiteWork): L => {
    const [name, qty, unit] = markOf(l).split('~');
    const was = markOf(l) ? { name, qty, unit } : null;
    return { ...l,
      ...(!l.productId && (!was || was.name !== mark36(w.line.name)) ? { name: w.line.name } : {}),
      ...(!was || was.qty !== String(w.line.qty) ? { qty: w.line.qty } : {}),
      ...(!was || was.unit !== w.line.unit ? { unit: w.line.unit } : {}),
      drawn: workMark(w) };
  };
  const next = [...lines.filter((l) => !gone.includes(l)).map((l) => { const w = byId.get(l.id); return w && changed.includes(w) ? upTo(l, w) : l; }),
    ...missing.map((w) => ({ id: w.id, action: 'install', name: w.line.name, qty: w.line.qty, unit: w.line.unit, drawn: workMark(w) } as unknown as L))];
  return { missing, changed, gone, lines: next };
}

/* ── The checks ── */
export interface LayoutCheck {
  code: 'no-size' | 'no-length' | 'not-joined' | 'odd-size' | 'uv-not-last' | 'uv-no-filter' | 'uv-hardness' | 'no-drain' | 'no-nrv' | 'no-brine' | 'brine-size' | 'brine-odd' | 'no-dosing' | 'sun' | 'no-depth';
  words: string;
  /** The manual or standard the advice comes from. */
  ref?: string;
  pipes?: string[]; items?: string[];
}
const listed = (n: number[]): string => `Pipe${n.length > 1 ? 's' : ''} ${n.join(', ')}`;
/** What the drawing still needs, and what practice asks of it. `facts.hardness`: the notebook's reading, mg/L. */
export function layoutChecks(layout: Layout | null | undefined, facts: { hardness?: number | null } = {}): LayoutCheck[] {
  const items = (Array.isArray(layout?.items) ? layout!.items : []).filter((i) => i.kind !== 'label');
  const pipes = drawnPipes(layout);
  const out: LayoutCheck[] = [];
  if (!items.length) return out;
  const noSize = pipes.flatMap((p, i) => (String(p.size ?? '').trim() ? [] : [i + 1]));
  if (noSize.length) out.push({ code: 'no-size', words: `${listed(noSize)}: no size`, pipes: noSize.map((n) => pipes[n - 1]!.id) });
  const noLength = pipes.flatMap((p, i) => (Number(p.mm) > 0 ? [] : [i + 1]));
  if (noLength.length) out.push({ code: 'no-length', words: `${listed(noLength)}: no length`, pipes: noLength.map((n) => pipes[n - 1]!.id) });
  const joined = new Set(pipes.flatMap((p) => [p.from, p.to]));
  const alone = items.filter((i) => !joined.has(i.id));
  if (alone.length && items.length > 1) out.push({ code: 'not-joined', words: `Not joined to anything: ${alone.map(partName).join(', ')}`, items: alone.map((i) => i.id) });
  /* A size its material is not usually made in: asked about, never refused (other series exist: BS 7291 PEX is 15 and 22 mm). */
  const odd: { size: string; std: NonNullable<ReturnType<typeof standardOf>>; ns: number[] }[] = [];
  pipes.forEach((p, i) => {
    const size = sizeKey(p.size), std = standardOf(p.type);
    if (!std || !size || std.sizes.includes(size)) return;
    const row = odd.find((o) => o.size === size && o.std.name === std.name);
    if (row) row.ns.push(i + 1); else odd.push({ size, std, ns: [i + 1] });
  });
  for (const { size, std, ns } of odd) {
    const unit = std.sizes[0]!.replace(/^\S+ /, ''), usual = std.sizes.every((x) => x.endsWith(` ${unit}`)) ? `${std.sizes.map((x) => x.replace(` ${unit}`, '')).join(', ')} ${unit}` : std.sizes.join(', ');
    out.push({ code: 'odd-size', words: `${listed(ns)}: ${size} ${std.name} — usual sizes ${usual}`, ...(std.standard ? { ref: std.standard } : {}), pipes: ns.map((n) => pipes[n - 1]!.id) });
  }
  const hard = Math.round(Number(facts?.hardness) * 10) / 10;
  const needs = new Map(layoutNeeds(layout).map((n) => [n.item, n]));
  const softens = (x: LayoutItem) => (x.kind === 'frp' && (!x.media || x.media === 'softener')) || x.kind === 'ro' || x.kind === 'roplant';
  for (const it of items) {
    if (!joined.has(it.id)) continue;
    const before = reach(items, pipes, it.id, 'up'), after = reach(items, pipes, it.id, 'down'), name = partName(it);
    if (it.kind === 'uv') {
      /* What follows it on the line (a part both before and after it is on a loop back to it, and is not "after"). */
      const later = after.filter((x) => ['bb20', 'cartridge', 'frp', 'ro', 'roplant', 'tank'].includes(x.kind) && !before.some((y) => y.id === x.id));
      if (later.length) out.push({ code: 'uv-not-last', words: `${name} is not the last stage: ${later.map(partName).join(', ')} after it`, ref: 'VIQUA manual: the UV last', items: [it.id] });
      if (!before.some((x) => ['bb20', 'cartridge', 'ro', 'roplant'].includes(x.kind))) out.push({ code: 'uv-no-filter', words: `${name}: no sediment filter before it`, ref: 'VIQUA manual: a 5 micron filter first', items: [it.id] });
      if (Number.isFinite(hard) && hard > 120 && !before.some(softens)) {
        out.push({ code: 'uv-hardness', words: `Hardness ${f(hard)} mg/L: soften before ${name} (120 mg/L or less)`, ref: 'VIQUA manual: under 120 mg/L', items: [it.id] });
      }
    }
    const need = needs.get(it.id);
    const lacks = (kind: LayoutKind) => need?.needs.find((n) => n.kind === kind && n.have === false);
    if (lacks('brine')) out.push({ code: 'no-brine', words: `${name}: no brine tank`, ref: need!.ref, items: [it.id] });
    if (lacks('dosing')) out.push({ code: 'no-dosing', words: `${name}: no dosing pump and tank${lacks('dosing')!.usual ? ' (most RO plants have them)' : ''}`, ref: need!.ref, items: [it.id] });
    /* A softener's brine tank of another size than its vessel takes. */
    if (it.kind === 'frp' && mediaOf(it)?.key === 'softener') {
      const want = own(BRINE_FOR, vesselCode(it.spec));
      const tank = pipes.map((p) => (p.from === it.id ? items.find((x) => x.id === p.to) : p.to === it.id ? items.find((x) => x.id === p.from) : undefined)).find((x) => x?.kind === 'brine');
      const got = /^brine-(\d+)$/.exec(String(tank?.spec ?? ''))?.[1];
      if (want && got && Number(got) !== want) out.push({ code: 'brine-size', words: `${name}: a ${vesselCode(it.spec)} vessel takes a ${want} L brine tank (${got} L drawn)`, ref: need?.ref ?? '', items: [it.id, tank!.id] });
    }
    /* A brine tank joined to parts none of which is a softener. */
    if (it.kind === 'brine') {
      const on = pipes.flatMap((p) => (p.from === it.id ? [items.find((x) => x.id === p.to)] : p.to === it.id ? [items.find((x) => x.id === p.from)] : [])).filter((x): x is LayoutItem => !!x);
      if (on.length && !on.some((x) => x.kind === 'frp' && mediaOf(x)?.key === 'softener')) out.push({ code: 'brine-odd', words: `${name}: joined to ${on.map(partName).join(', ')}, not to a softener`, ref: 'Ops price book: a softener with its brine tank and salt', items: [it.id, ...on.map((x) => x.id)] });
    }
    /* A vessel with no media named is asked for its drain line; one whose media is never backwashed (mixed-bed) is not. */
    const drain = it.kind === 'frp' && !need && mediaOf(it)?.backwash !== false ? { have: reach(items, pipes, it.id, 'down', FITTING).some((x) => x.kind === 'drain') } : lacks('drain') ? { have: false } : null;
    if (drain && !drain.have) {
      out.push(it.kind === 'roplant' ? { code: 'no-drain', words: `${name}: no reject line to a drain`, ref: 'An RO plant rejects part of its feed; air gap EN 1717', items: [it.id] }
        : { code: 'no-drain', words: `${name}: no drain line`, ref: 'Fleck 5600 and Clack WS1 manuals; air gap EN 1717', items: [it.id] });
    }
    if (it.kind === 'pump' && before.some((x) => x.kind === 'tank') && !after.some((x) => x.kind === 'nrv')) {
      out.push({ code: 'no-nrv', words: `${name}: no non-return valve after it`, ref: 'JoJo installation guide; EN 1717', items: [it.id] });
    }
  }
  /* Outdoors: what its maker asks for a part that stands in the sun and the rain (a roof or an enclosure answers for
     every part under it; a vessel may have its own cover and its valve its weather cover instead). */
  const covers = coversOf(layout);
  const under = (kinds: CoverKind[]) => new Set(covers.filter((c) => kinds.includes(c.kind)).flatMap((c) => c.over));
  const roofed = under(['roof', 'box']), boxed = under(['box']), jacketed = under(['jacket']), hooded = under(['valve']);
  /* A dosing set that doses chlorine (a DMI-65 vessel's): the only one a source in hand speaks of. */
  const chlorine = (id: string) => pipes.some((p) => { const o = p.from === id ? p.to : p.to === id ? p.from : null, x = o ? items.find((i) => i.id === o) : undefined; return !!x && x.kind === 'frp' && mediaOf(x)?.key === 'dmi65'; });
  for (const it of items) {
    if (it.out !== true) continue;
    const name = partName(it);
    /* A UV unit's maker says indoors: an open roof keeps the sun off it, only an enclosure keeps the weather off. */
    if (it.kind === 'uv') {
      if (!boxed.has(it.id)) out.push({ code: 'sun', words: roofed.has(it.id) ? `${name}: outdoors under a roof, not in an enclosure` : `${name}: outdoors, not in an enclosure`,
        ref: 'VIQUA manuals: for indoor use only, not to be exposed to the weather', items: [it.id] });
      continue;
    }
    if (roofed.has(it.id)) continue;
    const bare = `${name}: outdoors with no roof or enclosure`;
    if (it.kind === 'bb20') out.push({ code: 'sun', words: bare, ref: 'Pentair Big Blue sheet: water of 37.8 °C at most, and kept from freezing (a housing in the sun heats up)', items: [it.id] });
    else if (it.kind === 'dosing' && chlorine(it.id)) out.push({ code: 'sun', words: bare, ref: 'A chlorine (hypochlorite) solution loses strength in heat and sunlight: its labels and safety data sheets say cool, out of direct sunlight', items: [it.id] });
    else if (it.kind === 'frp') {
      const lacks = [jacketed.has(it.id) ? '' : 'cover on the vessel', hooded.has(it.id) ? '' : 'weather cover on its valve'].filter(Boolean);
      if (lacks.length) out.push({ code: 'sun', words: `${name}: outdoors with no ${lacks.join(' and no ')}`,
        ref: 'A composite vessel in the sun is painted or covered against UV (Pentair Structural installation instructions); a control valve outdoors takes its maker\'s weather cover (Clack WS1: IP55 with it)', items: [it.id] });
    }
  }
  const noDepth = pipes.flatMap((p, i) => (p.buried === true && !depthMm(p.depth) ? [i + 1] : []));
  if (noDepth.length) out.push({ code: 'no-depth', words: `${listed(noDepth)}: buried, no depth`, pipes: noDepth.map((n) => pipes[n - 1]!.id) });
  return out;
}

/** The layout as SVG: the parts with their names, each pipe a numbered tube with its arrow, and under the drawing the
 *  pipes' key, the list of pipes (from → to, size, type, length) and the checks, so nothing is written over another. */
export function layoutSvg(layout: Layout, o: DrawOptions & { background?: string | null; sheet?: boolean; facts?: { hardness?: number | null }; checks?: boolean; /** a name of its own for a second drawing on the same page */ id?: string } = {}): string {
  const mode: Mode = o.mode ?? 'layout';
  /* The words' size (a phone's narrow screen reads them larger); the drawing itself is the same. */
  const k = Number(o.text) > 0 ? Number(o.text) : 1;
  const g = layoutGeometry(layout, o), W = g.W, H = g.H;
  const items = (Array.isArray(layout?.items) ? layout.items : []).filter((i) => g.boxes.has(i.id));
  const byId = new Map(items.map((i) => [i.id, i]));
  const pipes = drawnPipes(layout).filter((p) => g.routes.has(p.id));
  const lacks = (p: Pipe) => !String(p.size ?? '').trim() || !(Number(p.mm) > 0);
  /* The shades' names are this drawing's own (two drawings on one page must not share them). */
  const sid = `sv${k > 1 ? 'p' : 'o'}${String(o.id ?? '').replace(/[^a-z0-9]/gi, '')}-`;
  const paint: Paint = (name, across) => `url(#${sid}${name}${across ? 'a' : 'd'})`;
  const draw: string[] = [];
  if (mode === 'layout' && o.background) draw.push(`<image href="${esc(o.background)}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice" opacity="0.45"/>`);
  for (const p of pipes) {
    const r = g.routes.get(p.id)!;
    /* A buried pipe lies in its trench (earth either side of it); a pipe through a wall crosses the wall's two faces. */
    const earth = p.buried === true ? `<g data-buried="${esc(p.id)}"><path d="${r.d}" fill="none" stroke="#8B6B4A" stroke-width="${f(r.width + 10)}" stroke-dasharray="2 6" opacity="0.6"/></g>` : '';
    let wall = '';
    if (Number(p.walls) > 0) {
      const leg = r.pts.slice(1).map((b, i) => ({ a: r.pts[i]!, b, len: dist(r.pts[i]!, b) })).sort((x, y) => y.len - x.len)[0];
      if (leg && leg.len > 1) {
        const u = { x: (leg.b.x - leg.a.x) / leg.len, y: (leg.b.y - leg.a.y) / leg.len }, q = { x: leg.a.x + (leg.b.x - leg.a.x) * 0.2, y: leg.a.y + (leg.b.y - leg.a.y) * 0.2 }, h = r.width / 2 + 9;
        const face = (d: number) => `M${f(q.x + u.x * d - u.y * h)} ${f(q.y + u.y * d + u.x * h)} L${f(q.x + u.x * d + u.y * h)} ${f(q.y + u.y * d - u.x * h)}`;
        wall = `<g data-wall="${esc(p.id)}"><path d="${face(-3.5)} ${face(3.5)}" fill="none" stroke="${CAP}" stroke-width="3"/></g>`;
      }
    }
    /* (Each beside the pipe's own group, which holds its tube and nothing else.) */
    draw.push(`${earth}<g data-pipe="${esc(p.id)}">${tube(r.d, r.width, lookOf(p.type))}</g>${wall}`);
  }
  for (const t of g.tees) draw.push(`<circle cx="${f(t.x)}" cy="${f(t.y)}" r="${f(t.r)}" fill="${INK}" data-tee=""/>`);
  for (const it of items) {
    const b = g.boxes.get(it.id)!;
    if (it.kind === 'label') {
      draw.push(`<g transform="translate(${f(b.x)} ${f(b.y)})" data-item="${esc(it.id)}" data-kind="label"><text x="0" y="${f(5 * k)}" font-size="${f(17 * k)}" text-anchor="middle" fill="${INK}" ${FONT} stroke="${HALO}" stroke-width="4" paint-order="stroke">${esc(partName(it))}</text></g>`);
      continue;
    }
    draw.push(`<g transform="translate(${f(b.x)} ${f(b.y)})" data-item="${esc(it.id)}" data-kind="${esc(it.kind)}">${mode === 'schematic' ? drawFlow(it, b.w, b.h) : drawReal(it, b.w, b.h, b.m, b.v, paint)}</g>`);
  }
  /* What protects the parts (as placed only: a flow diagram shows the water's way, not the site): a roof on its posts over
     the parts under it, an enclosure round them, a vessel's cover, its valve's hood; and a sun on a part that stands
     outdoors under nothing. */
  if (mode === 'layout') {
    const covers = coversOf(layout), roofed = new Set(covers.filter((c) => c.kind === 'roof' || c.kind === 'box').flatMap((c) => c.over));
    for (const c of covers) {
      const bs = [...new Set(c.over)].map((id) => (byId.get(id)?.kind === 'label' ? undefined : g.boxes.get(id))).filter((b): b is Box => !!b);
      if (!bs.length) continue;
      const x0 = Math.min(...bs.map((b) => b.x - b.w / 2)), x1 = Math.max(...bs.map((b) => b.x + b.w / 2)), top = Math.min(...bs.map((b) => b.y - b.h / 2)), foot = Math.max(...bs.map((b) => b.y + b.h / 2));
      const at = `data-cover="${esc(c.id)}" data-cover-kind="${c.kind}"`;
      if (c.kind === 'roof') draw.push(`<g ${at}><path d="M${f(x0 - 5)} ${f(top - 11)} V${f(foot)} M${f(x1 + 5)} ${f(top - 11)} V${f(foot)}" fill="none" stroke="${STEEL_D}" stroke-width="3"/>`
        + `<path d="M${f(x0 - 16)} ${f(top - 9)} L${f((x0 + x1) / 2)} ${f(top - 22)} L${f(x1 + 16)} ${f(top - 9)}" fill="none" stroke="${QUIET}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/></g>`);
      else if (c.kind === 'box') draw.push(`<g ${at}><rect x="${f(x0 - 10)}" y="${f(top - 10)}" width="${f(x1 - x0 + 20)}" height="${f(foot - top + 20)}" rx="8" fill="none" stroke="${QUIET}" stroke-width="2.5" stroke-dasharray="9 5"/></g>`);
      else for (const b of bs) draw.push(c.kind === 'jacket'
        ? `<g ${at}><rect x="${f(b.x - b.w / 2 + NZ - 4)}" y="${f(b.y - b.h / 2 + 12)}" width="${f(b.w - 2 * NZ + 8)}" height="${f(b.h - 12)}" rx="10" fill="${QUIET}" fill-opacity="0.14" stroke="${QUIET}" stroke-width="2" stroke-dasharray="2 4"/></g>`
        : `<g ${at}><path d="M${f(b.x - 15)} ${f(b.y - b.h / 2 + 12)} Q${f(b.x)} ${f(b.y - b.h / 2 - 16)} ${f(b.x + 15)} ${f(b.y - b.h / 2 + 12)}" fill="none" stroke="${QUIET}" stroke-width="3" stroke-linecap="round"/></g>`);
    }
    for (const it of items) {
      if (it.out !== true || it.kind === 'label' || roofed.has(it.id)) continue;
      const b = g.boxes.get(it.id)!, cx = b.x + b.w / 2 + 3, cy = b.y - b.h / 2 - 3;
      draw.push(`<g data-sun="${esc(it.id)}"><path d="${[0, 45, 90, 135, 180, 225, 270, 315].map((a) => { const r = a * Math.PI / 180; return `M${f(cx + Math.cos(r) * 6)} ${f(cy + Math.sin(r) * 6)} L${f(cx + Math.cos(r) * 9)} ${f(cy + Math.sin(r) * 9)}`; }).join(' ')}" stroke="${AMBER}" stroke-width="1.6" fill="none"/>`
        + `<circle cx="${f(cx)}" cy="${f(cy)}" r="4" fill="#F2B705" stroke="${AMBER}" stroke-width="1"/></g>`);
    }
  }
  /* Each pipe's arrow, then its number (amber while its size or length is missing; "≈" for an estimate). */
  for (const p of pipes) {
    const a = g.routes.get(p.id)!.arrow;
    if (!a) continue;
    const s = Math.max(9, g.routes.get(p.id)!.width + 3), nx = -a.dy, ny = a.dx;
    draw.push(`<path d="M${f(a.x + a.dx * s * 0.6)} ${f(a.y + a.dy * s * 0.6)} L${f(a.x - a.dx * s * 0.5 + nx * s * 0.5)} ${f(a.y - a.dy * s * 0.5 + ny * s * 0.5)} L${f(a.x - a.dx * s * 0.5 - nx * s * 0.5)} ${f(a.y - a.dy * s * 0.5 - ny * s * 0.5)} Z" fill="#FFFFFF" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round" data-pipe-arrow="${esc(p.id)}"/>`);
  }
  const numberTag = (x: number, y: number, n: number, p: Pipe, r: number, attr: string) => {
    const c = lacks(p) ? AMBER : PIPE, t = `${p.how === 'estimated' && Number(p.mm) > 0 ? '≈' : ''}${n}`, w = Math.max(2 * r, (t.length * 0.62 + 0.9) * r * 1.1);
    return `<g transform="translate(${f(x)} ${f(y)})" ${attr}><rect x="${f(-w / 2)}" y="${f(-r)}" width="${f(w)}" height="${f(2 * r)}" rx="${f(r)}" fill="#FFFFFF" stroke="${c}" stroke-width="2"/>`
      + `<text y="${f(r * 0.4)}" font-size="${f(r * 1.08)}" font-weight="700" text-anchor="middle" fill="${c}" ${FONT}>${esc(t)}</text></g>`;
  };
  /* The parts' names over the pipes, then the numbers over everything. */
  for (const it of items) {
    if (it.kind === 'label') continue;
    const n = g.names.get(it.id);
    if (!n) continue;
    const x = n.x, y = n.y;
    const put = `text-anchor="${n.anchor}" ${FONT} stroke="${HALO}" stroke-width="4" paint-order="stroke"`;
    draw.push(`<text x="${f(x)}" y="${f(y)}" font-size="${f(15 * k)}" fill="${INK}" ${put} data-name="${esc(it.id)}">${esc(n.text)}</text>`
      + (n.size ? `<text x="${f(x)}" y="${f(y + 14 * k)}" font-size="${f(11.5 * k)}" fill="${QUIET}" ${put} data-size="${esc(it.id)}">${esc(n.size)}</text>` : ''));
  }
  pipes.forEach((p, i) => { const t = g.routes.get(p.id)!.tag; draw.push(numberTag(t.x, t.y, i + 1, p, 12 * k, `data-pipe-tag="${esc(p.id)}"`)); });

  /* Under the drawing. */
  const under: string[] = [];
  const checks = o.checks === false ? [] : layoutChecks(layout, o.facts);
  let y = H;
  const says = (x: number, yy: number, t: string, size: number, fill = INK, anchor = 'start') => `<text x="${f(x)}" y="${f(yy)}" font-size="${f(size)}"${anchor === 'start' ? '' : ` text-anchor="${anchor}"`} fill="${fill}" ${FONT}>${esc(t)}</text>`;
  /* Words broken into lines that fit from x to the sheet's edge (a letter about half its size wide). */
  const fold = (t: string, x: number, size: number): string[] => {
    const max = Math.max(12, Math.floor((W - 16 - x) / (size * 0.53)));
    const lines: string[] = [];
    for (const w of String(t).split(/\s+/).filter(Boolean).flatMap((v) => (v.length > max ? v.match(new RegExp(`.{1,${max}}`, 'g')) ?? [v] : [v]))) {
      const last = lines[lines.length - 1];
      if (last !== undefined && `${last} ${w}`.length <= max) lines[lines.length - 1] = `${last} ${w}`; else lines.push(w);
    }
    return lines.length ? lines : [''];
  };
  const cut = (t: string, x: number, size: number): string => { const max = Math.max(8, Math.floor((W - 16 - x) / (size * 0.53))); return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t; };
  const needs = layoutNeeds(layout), works = layoutWorks(layout);
  if (pipes.length || checks.length || needs.length || works.length) {
    under.push(`<line x1="16" y1="${H + 6}" x2="${W - 16}" y2="${H + 6}" stroke="#CFE3EF" stroke-width="1"/>`);
    y += 12;
  }
  if (pipes.length) {
    y += 16 * k;
    under.push(`<g data-note="">${says(16, y, 'Not to scale · lengths as written', 12 * k, QUIET)}</g>`);
    y += 8 * k;
    /* The key: one sample of each size and material on the drawing. */
    const kinds = [...new Map(pipes.map((p) => [`${String(p.size ?? '').trim()}|${String(p.type ?? '').trim()}`, p])).values()];
    const rh = 24 * k;
    let x = 16;
    kinds.forEach((p, i) => {
      const t = [p.size, p.type].filter((v) => v && String(v).trim()).join(' ') || 'Size and type not given';
      const w = 46 + t.length * 13 * k * 0.56 + 20 * k;
      if (i > 0 && x + w > W - 16) { x = 16; y += rh; }
      under.push(`<g data-key="${esc(`${p.size ?? ''}|${p.type ?? ''}`)}">${tube(`M${f(x)} ${f(y + rh / 2)} L${f(x + 36)} ${f(y + rh / 2)}`, pipeWidth(p.size), lookOf(p.type))}${says(x + 46, y + rh / 2 + 4.5 * k, t, 13 * k)}</g>`);
      x += w;
    });
    y += rh + 4 * k;
    const rowH = (k > 1 ? 40 : 24) * k;
    pipes.forEach((p, i) => {
      const base = y + 10 + i * rowH + 6 * k;
      const route = `${partName(byId.get(p.from))} → ${partName(byId.get(p.to))}`;
      under.push(`<g data-pipe-row="${esc(p.id)}">${numberTag(30 * k, base - 5 * k, i + 1, p, 10 * k, '')}`
        + says(54 * k, base, cut(route, 54 * k + (k > 1 ? 0 : 300), 15 * k), 15 * k)
        + (k > 1 ? says(54 * k, base + 15 * k, pipeWords(p) || 'Size and length not given', 15 * k)
          : says(W - 20, base, pipeWords(p) || 'Size and length not given', 15, INK, 'end')) + '</g>');
    });
    y += 10 + pipes.length * rowH;
  }
  /* What goes with each vessel and plant: its name, then what it needs, one after another. */
  if (needs.length) {
    const lh = 16.5 * k, x0 = 54 * k;
    y += (pipes.length ? 8 : 14) * k;
    under.push(`<g data-note="needs">${says(16, y + 4 * k, 'Goes with', 12 * k, QUIET)}</g>`);
    y += 12 * k;
    for (const n of needs) {
      const lines = fold(`${n.name}: ${n.needs.map((x) => x.words).join(' · ')}`, x0, 14 * k);
      under.push(`<g data-needs="${esc(n.item)}"><rect x="${f(27 * k)}" y="${f(y + lh - 9.5 * k)}" width="${f(6 * k)}" height="${f(6 * k)}" rx="${f(1.2 * k)}" fill="${PIPE}"/>${lines.map((t, i) => says(x0, y + lh * (i + 1) - 3 * k, t, 14 * k)).join('')}</g>`);
      y += lines.length * lh + 4 * k;
    }
  }
  /* The site works: what protects the parts, what is dug and what is drilled, each with its size or its count. */
  if (works.length) {
    const lh = 16.5 * k, x0 = 54 * k;
    y += (pipes.length || needs.length ? 8 : 14) * k;
    under.push(`<g data-note="works">${says(16, y + 4 * k, 'Site works', 12 * k, QUIET)}</g>`);
    y += 12 * k;
    for (const w of works) {
      const lines = fold(w.words, x0, 14 * k);
      under.push(`<g data-work="${esc(w.key)}"><rect x="${f(27 * k)}" y="${f(y + lh - 9.5 * k)}" width="${f(6 * k)}" height="${f(6 * k)}" rx="${f(1.2 * k)}" fill="${QUIET}"/>${lines.map((t, i) => says(x0, y + lh * (i + 1) - 3 * k, t, 14 * k)).join('')}</g>`);
      y += lines.length * lh + 4 * k;
    }
  }
  if (checks.length) {
    const lh = 16.5 * k, x0 = 54 * k;
    y += 8 * k;
    for (const c of checks) {
      const lines = fold(c.words, x0, 14 * k), refs = c.ref ? fold(c.ref, x0, 11.5 * k) : [];
      under.push(`<g data-check="${c.code}"><circle cx="${f(30 * k)}" cy="${f(y + lh - 7.5 * k)}" r="${f(5 * k)}" fill="${AMBER}"/>`
        + lines.map((t, i) => says(x0, y + lh * (i + 1) - 3 * k, t, 14 * k)).join('')
        + refs.map((t, i) => says(x0, y + lh * lines.length + 13 * k * (i + 1) - 2 * k, t, 11.5 * k, QUIET)).join('') + '</g>');
      y += lines.length * lh + refs.length * 13 * k + 5 * k;
    }
    y += 2 * k;
  }
  const total = Math.ceil(y > H ? y + 10 : H);
  const parts: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${total}" width="${W}" height="${total}" data-sitevision="layout" data-mode="${mode}">`];
  /* The white sheet, unless the page lays the background photo under the drawing itself. */
  if (mode === 'layout' && items.some((i) => i.kind !== 'label')) parts.push(shadeDefs(sid));
  if (o.sheet !== false) parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="#FFFFFF"/>`);
  parts.push(...draw);
  if (total > H) parts.push(`<rect x="0" y="${H}" width="${W}" height="${total - H}" fill="#FFFFFF"/>`, ...under);
  parts.push('</svg>');
  return parts.join('');
}

/* ── Typical setups to start a layout from, each as its maker's installation guide lays it out; adjusted on site.
      A length is never given (it is measured on site), a size only where the guide gives one. ── */
type Part = readonly [id: string, kind: LayoutKind, x: number, y: number, label?: string, spec?: string, media?: string];
type Run = readonly [from: string, to: string, size?: string, type?: string];
const boxH = (kind: LayoutKind, spec?: string): number => boxOf({ id: '', kind, x: 0, y: 0, spec: spec ?? null }, 'layout', 1).h;
/* A part's `y` is its line's: the part is set so its port sits on the line (a tank its outlet, at the foot; a pressure
   tank under the line that tees down to it), so the runs are drawn straight. What stands beside a part (its brine tank,
   its dosing set) or under it (a drain) is placed as given. */
const onLine = (kind: LayoutKind, spec: string | undefined, y: number): number => {
  if (kind === 'drain' || kind === 'gauge' || kind === 'label' || kind === 'brine' || kind === 'dosing') return y;
  const it = { id: '', kind, x: 0, y: 0, spec: spec ?? null }, b = boxOf(it, 'layout', 1), p = portsOf(it, b.w, b.h, 'layout', 1, 1);
  const off = p.in === p.out && kind === 'tank' ? -p.in.y + STUB + 24 : kind === 'tank' ? -p.out.y : -p.in.y;
  return Math.round((y + off / 700) * 10000) / 10000;
};
/** Where a part stands when it shares the floor of a part set on a line (`of`: that part's kind, model and line). */
const beside = (kind: LayoutKind, spec: string | undefined, of: readonly [LayoutKind, string | undefined, number]): number =>
  Math.round((onLine(of[0], of[1], of[2]) + (boxH(of[0], of[1]) - boxH(kind, spec)) / 2 / 700) * 10000) / 10000;
const setup = (parts: readonly Part[], runs: readonly Run[]): Layout => ({
  background: null,
  items: parts.map(([id, kind, x, y, label, spec, media]) => ({ id, kind, x, y: onLine(kind, spec, y), ...(label ? { label } : {}), ...(spec ? { spec } : {}), ...(media ? { media } : {}) })),
  pipes: runs.map(([from, to, size, type], i) => ({ id: `j${i + 1}`, from, to, ...(size ? { size } : {}), ...(type ? { type } : {}) }))
});
export interface TypicalSetup { key: string; words: string; source: string; layout: Layout }
const V1054 = ['frp', 'frp-1054', 0.42] as const, V1865 = ['frp', 'frp-1865', 0.3] as const, P500 = ['roplant', plantKey('CRO-500LPH-2X4040'), 0.44] as const, P3000 = ['roplant', plantKey('CRO-3000LPH-6X4080-3PH'), 0.3] as const;
export const TYPICAL_SETUPS: readonly TypicalSetup[] = [
  { key: 'whole-house', words: 'Whole-house filtration', source: 'VIQUA manual 520110: a 5 micron sediment filter must precede the UV; the UV the final piece of treatment equipment',
    layout: setup([['in', 'inlet', 0.06, 0.5, 'Municipal in'], ['v1', 'valve', 0.2, 0.5, 'Isolation valve'], ['s1', 'bb20', 0.36, 0.5, 'Sediment', 'bb20'], ['c1', 'bb20', 0.52, 0.5, 'Carbon', 'bb20'], ['u1', 'uv', 0.72, 0.5], ['out', 'outlet', 0.93, 0.5, 'House']],
      [['in', 'v1'], ['v1', 's1'], ['s1', 'c1'], ['c1', 'u1'], ['u1', 'out']]) },
  { key: 'softener', words: 'Softener with its brine tank', source: 'Ops price book: a softener with its brine tank (by the vessel\'s size) and salt. Fleck 5600 and Clack WS1 manuals: a bypass at the valve; a ⅜ in brine line; the drain line ½ in at least, ending over an air gap of twice its diameter, never under 1 in',
    layout: setup([['in', 'inlet', 0.06, 0.42, 'Municipal in'], ['v1', 'valve', 0.19, 0.42, 'Isolation valve'], ['s1', 'bb20', 0.33, 0.42, 'Sediment', 'bb20'], ['b1', 'bypass', 0.47, 0.42, 'Bypass valve'], ['f1', 'frp', 0.61, 0.42, 'Softener', 'frp-1054', 'softener'],
      ['bt1', 'brine', 0.72, beside('brine', 'brine-100', V1054), 'Brine tank and salt', 'brine-100'], ['out', 'outlet', 0.93, 0.42, 'House'], ['d1', 'drain', 0.56, 0.9, 'Drain (air gap)']],
      [['in', 'v1'], ['v1', 's1'], ['s1', 'b1'], ['b1', 'f1'], ['f1', 'out'], ['f1', 'bt1', '3/8 in', 'PE tubing'], ['f1', 'd1', '1/2 in']]) },
  { key: 'dmi65', words: 'DMI-65 with its dosing pump and tank', source: 'Ops price book: a DMI-65 vessel pairs with the dosing kit (pump, 40 L or 100 L tank, chlorine powder). Fleck 5600 and Clack WS1 manuals: the drain line over an air gap',
    layout: setup([['in', 'inlet', 0.06, 0.42, 'Borehole in'], ['v1', 'valve', 0.2, 0.42, 'Isolation valve'], ['ds1', 'dosing', 0.4, beside('dosing', 'dose-40', V1054), 'Chlorine dosing', 'dose-40'], ['f1', 'frp', 0.56, 0.42, 'DMI-65', 'frp-1054', 'dmi65'],
      ['out', 'outlet', 0.93, 0.42, 'House'], ['d1', 'drain', 0.64, 0.9, 'Drain (air gap)']],
      [['in', 'v1'], ['v1', 'f1'], ['ds1', 'f1', undefined, 'PE tubing'], ['f1', 'out'], ['f1', 'd1', '1/2 in']]) },
  { key: 'backup', words: 'Municipal backup: tank and pump', source: 'JoJo Water Storage Solutions installation guide: ball valves between feed and tank, tank and pump, pump and house; non-return valves between pump and mains and house and mains; 25 mm at least from tank to pump',
    layout: setup([['in', 'inlet', 0.05, 0.62, 'Municipal in'], ['v1', 'valve', 0.16, 0.62, 'Ball valve'], ['t1', 'tank', 0.31, 0.62, 'Tank (float valve)'], ['v2', 'valve', 0.46, 0.62, 'Ball valve'], ['p1', 'pump', 0.58, 0.62, 'Pump and controller'],
      ['n1', 'nrv', 0.7, 0.5, 'Non-return valve'], ['v3', 'valve', 0.82, 0.5, 'Ball valve'], ['out', 'outlet', 0.94, 0.5, 'House'], ['n2', 'nrv', 0.5, 0.16, 'Non-return valve (mains)']],
      [['in', 'v1'], ['v1', 't1'], ['t1', 'v2', '25 mm'], ['v2', 'p1', '25 mm'], ['p1', 'n1'], ['n1', 'v3'], ['v3', 'out'], ['in', 'n2'], ['n2', 'out']]) },
  { key: 'backup-uv', words: 'Backup with filtration and UV', source: 'JoJo installation guide, then VIQUA: sediment, carbon, and the UV last',
    layout: setup([['in', 'inlet', 0.05, 0.3, 'Municipal in'], ['v1', 'valve', 0.16, 0.3, 'Ball valve'], ['t1', 'tank', 0.31, 0.3, 'Tank (float valve)'], ['v2', 'valve', 0.46, 0.3, 'Ball valve'], ['p1', 'pump', 0.58, 0.3, 'Pump and controller'],
      ['n1', 'nrv', 0.71, 0.18, 'Non-return valve'], ['v3', 'valve', 0.84, 0.18, 'Ball valve'], ['n2', 'nrv', 0.18, 0.74, 'Non-return valve (mains)'],
      ['s1', 'bb20', 0.4, 0.74, 'Sediment', 'bb20'], ['c1', 'bb20', 0.54, 0.74, 'Carbon', 'bb20'], ['u1', 'uv', 0.72, 0.74], ['out', 'outlet', 0.93, 0.74, 'House']],
      [['in', 'v1'], ['v1', 't1'], ['t1', 'v2', '25 mm'], ['v2', 'p1', '25 mm'], ['p1', 'n1'], ['n1', 'v3'], ['v3', 's1'], ['in', 'n2'], ['n2', 's1'], ['s1', 'c1'], ['c1', 'u1'], ['u1', 'out']]) },
  { key: 'ro', words: 'Under-sink RO', source: 'RO installation manuals: feed valve, sediment, carbon, membrane, storage tank, post-carbon, tap; the reject line to a drain saddle above the trap',
    layout: setup([['in', 'inlet', 0.05, 0.4, 'Cold feed'], ['v1', 'valve', 0.16, 0.4, 'Feed valve'], ['s1', 'cartridge', 0.28, 0.4, 'Sediment', 'cartridge-10'], ['c1', 'cartridge', 0.4, 0.4, 'Carbon', 'cartridge-10'], ['m1', 'ro', 0.54, 0.4, 'Membrane'],
      ['t1', 'tank', 0.69, 0.4, 'Storage tank', 'tank-ro-3.2'], ['c2', 'cartridge', 0.82, 0.4, 'Post-carbon', 'cartridge-10'], ['out', 'outlet', 0.94, 0.4, 'Tap'], ['d1', 'drain', 0.54, 0.82, 'Drain saddle']],
      [['in', 'v1', undefined, 'PE tubing'], ['v1', 's1', undefined, 'PE tubing'], ['s1', 'c1', undefined, 'PE tubing'], ['c1', 'm1', undefined, 'PE tubing'], ['m1', 't1', undefined, 'PE tubing'], ['t1', 'c2', undefined, 'PE tubing'], ['c2', 'out', undefined, 'PE tubing'], ['m1', 'd1', undefined, 'PE tubing']]) },
  { key: 'ro-plant', words: 'Commercial RO plant', source: 'Ops price book: the 500 L/h plant (2 × 4040), pre-made; most plants are paired with a dosing pump and tank (the owner, 12 November). JoJo installation guide for the tank, pump and non-return valve',
    layout: setup([['in', 'inlet', 0.05, 0.44, 'Feed'], ['v1', 'valve', 0.15, 0.44, 'Feed valve'], ['ds1', 'dosing', 0.26, beside('dosing', 'dose-40', P500), 'Antiscalant dosing', 'dose-40'], ['pl1', 'roplant', 0.4, 0.44, undefined, P500[1]],
      ['t1', 'tank', 0.58, 0.5, 'Clean water tank', 'tank-1000'], ['p1', 'pump', 0.74, 0.5, 'Pump and controller'], ['n1', 'nrv', 0.84, 0.38, 'Non-return valve'], ['out', 'outlet', 0.94, 0.38, 'To the taps'], ['d1', 'drain', 0.44, 0.9, 'Drain (reject)']],
      [['in', 'v1'], ['v1', 'pl1'], ['ds1', 'pl1', undefined, 'PE tubing'], ['pl1', 't1'], ['t1', 'p1', '25 mm'], ['p1', 'n1'], ['n1', 'out'], ['pl1', 'd1']]) },
  { key: 'ro-industrial', words: 'Industrial RO plant, 3 000 L/h', source: 'Ops price book: the 3 000 L/h plant (6 × 4080, three-phase), pre-made on its frame, after a media vessel; most plants are paired with a dosing pump and tank (the owner, 12 November). JoJo installation guide for the tanks, pumps and non-return valves',
    layout: setup([['t1', 'tank', 0.09, 0.3, 'Raw water tank', 'tank-2400'], ['p1', 'pump', 0.25, 0.3, 'Raw water pump'], ['n1', 'nrv', 0.35, 0.18, 'Non-return valve'], ['f1', 'frp', 0.46, 0.18, 'AFM filter', 'frp-1865', 'afm'],
      ['ds1', 'dosing', 0.6, 0.36, 'Antiscalant dosing', 'dose-100'], ['pl1', 'roplant', 0.8, 0.3, undefined, P3000[1]],
      ['d1', 'drain', 0.56, 0.6, 'Drain (backwash)'], ['d2', 'drain', 0.93, 0.6, 'Drain (reject)'],
      ['t2', 'tank', 0.2, 0.84, 'Clean water tank', 'tank-2400'], ['p2', 'pump', 0.42, 0.84, 'Delivery pump'], ['n2', 'nrv', 0.56, 0.72, 'Non-return valve'], ['out', 'outlet', 0.72, 0.72, 'To the plant']],
      [['t1', 'p1', '40 mm'], ['p1', 'n1'], ['n1', 'f1'], ['f1', 'pl1'], ['ds1', 'pl1', undefined, 'PE tubing'], ['f1', 'd1'], ['pl1', 'd2'], ['pl1', 't2'], ['t2', 'p2', '40 mm'], ['p2', 'n2'], ['n2', 'out']]) }
];

/** A photo's marks as SVG over a picture of width × height pixels (the marks only: the photo sits under it). */
export function marksSvg(marks: Mark[], o: { width?: number | null; height?: number | null; fit?: 'cover' | 'contain' } = {}): string {
  const W = Number(o.width) > 0 ? Number(o.width) : 1000, H = Number(o.height) > 0 ? Number(o.height) : 750;
  const u = Math.max(W, H) / 1000;   /* strokes and words keep their size whatever the picture's resolution */
  const sw = f(4 * u), fs = f(26 * u), halo = f(7 * u);
  /* Laid over the photo as the photo is shown: cropped to its box (cover) or whole (contain). */
  const fit = o.fit === 'cover' ? 'xMidYMid slice' : 'xMidYMid meet';
  const parts: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="${fit}" width="100%" height="100%" data-sitevision="marks">`];
  const says = (x: number, y: number, t: string, anchor = 'middle') =>
    `<text x="${f(x)}" y="${f(y)}" font-size="${fs}" text-anchor="${anchor}" fill="${MARK}" font-family="Arial, sans-serif" font-weight="700" stroke="${HALO}" stroke-width="${halo}" paint-order="stroke">${esc(t)}</text>`;
  for (const m of Array.isArray(marks) ? marks : []) {
    const x1 = clamp01(m.x1) * W, y1 = clamp01(m.y1) * H;
    const x2 = clamp01(m.x2 ?? m.x1) * W, y2 = clamp01(m.y2 ?? m.y1) * H;
    const id = ` data-mark="${esc(m.id)}"`;
    if (m.kind === 'arrow') {
      const a = Math.atan2(y2 - y1, x2 - x1), h = 22 * u;
      const hx1 = x2 - h * Math.cos(a - 0.45), hy1 = y2 - h * Math.sin(a - 0.45), hx2 = x2 - h * Math.cos(a + 0.45), hy2 = y2 - h * Math.sin(a + 0.45);
      parts.push(`<g${id}><path d="M${f(x1)} ${f(y1)} L${f(x2)} ${f(y2)} M${f(hx1)} ${f(hy1)} L${f(x2)} ${f(y2)} L${f(hx2)} ${f(hy2)}" fill="none" stroke="${HALO}" stroke-width="${f(8 * u)}" stroke-linecap="round" stroke-linejoin="round"/>`
        + `<path d="M${f(x1)} ${f(y1)} L${f(x2)} ${f(y2)} M${f(hx1)} ${f(hy1)} L${f(x2)} ${f(y2)} L${f(hx2)} ${f(hy2)}" fill="none" stroke="${MARK}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`
        + (m.text ? says(x1, y1 - 12 * u, String(m.text)) : '') + '</g>');
    } else if (m.kind === 'circle') {
      const r = Math.max(4, clamp01(m.r ?? 0.05) * Math.max(W, H));
      parts.push(`<g${id}><circle cx="${f(x1)}" cy="${f(y1)}" r="${f(r)}" fill="none" stroke="${HALO}" stroke-width="${f(8 * u)}"/><circle cx="${f(x1)}" cy="${f(y1)}" r="${f(r)}" fill="none" stroke="${MARK}" stroke-width="${sw}"/>`
        + (m.text ? says(x1, y1 - r - 10 * u, String(m.text)) : '') + '</g>');
    } else if (m.kind === 'label') {
      parts.push(`<g${id}>${says(x1, y1, String(m.text ?? ''))}</g>`);
    } else if (m.kind === 'measure') {
      const a = Math.atan2(y2 - y1, x2 - x1), t = 12 * u, nx = -Math.sin(a) * t, ny = Math.cos(a) * t;
      const d = `M${f(x1)} ${f(y1)} L${f(x2)} ${f(y2)} M${f(x1 + nx)} ${f(y1 + ny)} L${f(x1 - nx)} ${f(y1 - ny)} M${f(x2 + nx)} ${f(y2 + ny)} L${f(x2 - nx)} ${f(y2 - ny)}`;
      parts.push(`<g${id}><path d="${d}" fill="none" stroke="${HALO}" stroke-width="${f(8 * u)}" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${MARK}" stroke-width="${sw}" stroke-linecap="round"${m.how === 'estimated' ? ` stroke-dasharray="${f(14 * u)} ${f(9 * u)}"` : ''}/>`
        + says((x1 + x2) / 2, (y1 + y2) / 2 - 14 * u, [lengthWords(m.mm, m.how), m.text].filter(Boolean).join(' · ')) + '</g>');
    }
  }
  parts.push('</svg>');
  return parts.join('');
}

/** The pipe lengths by size and type (what Phase 3's Parts panel lists): the total, how much of it measured, and how many
 *  pipes have no length yet. Sorted by size, then type. */
export function pipeTotals(layout: Layout | null | undefined): { size: string; type: string; mm: number; measuredMm: number; estimatedMm: number; pipes: number; noLength: number }[] {
  const out = new Map<string, { size: string; type: string; mm: number; measuredMm: number; estimatedMm: number; pipes: number; noLength: number }>();
  for (const p of Array.isArray(layout?.pipes) ? layout!.pipes : []) {
    const size = String(p.size ?? '').trim(), type = String(p.type ?? '').trim();
    const k = `${size}|${type}`;
    const row = out.get(k) ?? { size, type, mm: 0, measuredMm: 0, estimatedMm: 0, pipes: 0, noLength: 0 };
    const mm = Number(p.mm);
    row.pipes += 1;
    if (Number.isFinite(mm) && mm > 0) {
      row.mm += mm;
      if (p.how === 'estimated') row.estimatedMm += mm; else row.measuredMm += mm;
    } else row.noLength += 1;
    out.set(k, row);
  }
  return [...out.values()].map((r) => ({ ...r, mm: Math.round(r.mm), measuredMm: Math.round(r.measuredMm), estimatedMm: Math.round(r.estimatedMm) }))
    .sort((a, b) => a.size.localeCompare(b.size, undefined, { numeric: true }) || a.type.localeCompare(b.type));
}
