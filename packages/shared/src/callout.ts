/**
 * V10.1 CO-1 — the call-out card, built for its purpose and the systems on site (the owner, 23 November 2026: "dispatch to
 * the logistics app depending on the customer's profile and water type and nature of call-out … the technician and call-out
 * job cards … a helpful practical interface"; spec docs/v10/planning technician field workflow §B–§L in Puriflow Ops).
 *
 * Ops books a call-out with a visit purpose, the systems it is about and the water source (CalloutBrief), and sends it
 * with the customer's history (TechHistory). The card on the phone is composed from that: Site & source for every visit,
 * one module per system (an RO's survey or its checks; any other system its general check until its own module is built),
 * Findings, Outcome — then the review and the signatures. Nothing is ever preselected; a check is Pass only when the
 * technician says so; Not tested needs a reason and Issue found a note (§J2). The record keeps the template's name and
 * version, and the report Ops receives is self-describing (labels with the answers), so what was signed reads the same
 * later whatever the template becomes (§J3).
 *
 * The field lists follow the spec's §D and §E. Which measurements are compulsory is the owner's (or a working Puriflow
 * technician's) decision (addendum §H): none is forced here beyond the water source, the outcome, and a note or reason
 * where a result needs one.
 */

export const CALLOUT_TEMPLATE = 'callout';
/* v2 (CO-2, 24 November 2026): whole-house filtration and UV have their own modules (spec §F1, §F2); v1 gave them the
   general system check. A card keeps the version it was started on to the end: its answers are keyed to that version's
   modules, so a card begun on v1 is never moved under the technician's hands. */
/* v3 (CO-3): a borehole has its own steps — source and lab, tanks, pumps, vessels, pipe runs (spec §G1–§G6). */
/* v4 (CO-4): a commercial RO plant (spec §H1) and a dispenser seen on a call-out have their own steps. */
/* v7 (CO-8c): a commercial RO plant's commissioning (spec §H2) is a visit of its own — never a survey's or a check's steps. */
export const CALLOUT_TEMPLATE_VERSION = 7;
export const CALLOUT_TEMPLATE_VERSIONS: readonly number[] = [1, 2, 3, 4, 5, 6, 7];
/** The version a record is on (a version this app knows), else the current one. */
export const calloutVersionOf = (rec: { version?: unknown } | null | undefined): number =>
  typeof rec?.version === 'number' && CALLOUT_TEMPLATE_VERSIONS.includes(rec.version) ? rec.version : CALLOUT_TEMPLATE_VERSION;

export type CalloutPurpose = 'survey' | 'fault' | 'maintenance' | 'warranty' | 'inspection' | 'commissioning';
export const CALLOUT_PURPOSES: { v: CalloutPurpose; label: string }[] = [
  { v: 'survey', label: 'Site survey (before an installation)' },
  { v: 'fault', label: 'Fault diagnosis' },
  { v: 'maintenance', label: 'Maintenance assessment' },
  { v: 'warranty', label: 'Warranty assessment' },
  { v: 'inspection', label: 'Inspect an existing system' },
  { v: 'commissioning', label: 'Commissioning (commercial RO)' }
];
/** CO-8c (§H2): commissioning is for a commercial RO plant only (the office books it with the plant alone). */
export const COMMISSIONING_KINDS: readonly CalloutSystemKind[] = ['ro-commercial'];

export type CalloutSystemKind = 'ro' | 'house' | 'uv' | 'borehole' | 'ro-commercial' | 'dispenser' | 'other';
export const CALLOUT_SYSTEM_KINDS: { v: CalloutSystemKind; label: string }[] = [
  { v: 'ro', label: 'Under-sink RO' },
  { v: 'house', label: 'Whole-house filtration' },
  { v: 'uv', label: 'UV' },
  { v: 'borehole', label: 'Borehole system' },
  { v: 'ro-commercial', label: 'Commercial RO' },
  { v: 'dispenser', label: 'Dispenser' },
  { v: 'other', label: 'Other' }
];

export type WaterSource = 'municipal' | 'borehole' | 'rainwater' | 'tanker' | 'mixed' | 'unknown';
export const WATER_SOURCES: { v: WaterSource; label: string }[] = [
  { v: 'municipal', label: 'Municipal' },
  { v: 'borehole', label: 'Borehole' },
  { v: 'rainwater', label: 'Rainwater' },
  { v: 'tanker', label: 'Tanker / delivered' },
  { v: 'mixed', label: 'Mixed' },
  { v: 'unknown', label: 'Not known' }
];

/** What the office booked: the purpose, the systems (each with its own id, so its answers never move to another), the
 *  water source as the office has it, the symptoms the customer reported, and the brief in the office's words. */
export interface CalloutBrief {
  purpose: CalloutPurpose;
  systems: { id: string; kind: CalloutSystemKind; label: string }[];
  source: WaterSource;
  symptoms?: string[];
  brief: string;
}

/** What the technician sees before going: the systems on site, past visits, the earlier call-outs' open findings. */
export interface TechHistory {
  waterSource?: string | null;
  access?: string | null;
  /** id: the record's own id for the system (as the brief's systems carry it); housings: as the record lists them. */
  systems: { id?: string; label: string; installedOn?: string | null; housings?: string[]; vessels?: string[]; equipment?: string[];
    parts?: { name: string; lastChanged?: string | null; due?: string | null }[] }[];
  visits: { date: string; kind: string; detail: string; jobRef?: string | null; technician?: string | null }[];
  openFindings?: { date: string; jobRef?: string | null; text: string }[];
}

/* ── The result vocabulary (§J2) ── */
export type CheckResult = 'pass' | 'issue' | 'not-tested' | 'not-accessible' | 'na';
export const CHECK_RESULTS: { v: CheckResult; label: string }[] = [
  { v: 'pass', label: 'Pass' },
  { v: 'issue', label: 'Issue found' },
  { v: 'not-tested', label: 'Not tested' },
  { v: 'not-accessible', label: 'Not accessible' },
  { v: 'na', label: 'N/A' }
];

/** ref: one of the things on this card (Borehole, Tank 1, Pump 2, the other systems …) — a pipe run's two ends (§G5). */
export type FieldKind = 'choice' | 'multi' | 'number' | 'dims' | 'text' | 'check' | 'ref';
export interface FieldDef {
  id: string;
  label: string;
  kind: FieldKind;
  options?: string[];
  unit?: string;
  /** Shown only when another answer in the same module says so (and, with `and`, a second one too). */
  showIf?: { field: string; is: string[]; and?: { field: string; is: string[] } };
  /** A heading the card draws above the first field of a group (one per stage), and the label shown under it; the
   *  report keeps the full label. */
  group?: string;
  short?: string;
  /** A value read off a label: no Measured / Estimated to choose. */
  noHow?: boolean;
  /** A reading taken only by measuring ("only if measured"): no Measured / Estimated to choose on the card. */
  measuredOnly?: boolean;
  /** One of a repeated set (a stage, a tank, a pump, a vessel, a run): its heading folds it away on the card. */
  fold?: boolean;
  /** A Pass that needs its proof (§J2, §F2): a note saying how, or one of these answers (a field of the same module, or a
   *  full key such as "site.lab"); `need` is what the card asks. */
  proof?: { need: string; or: string[] };
  /** The template version a field is asked from (CO-5): a card keeps the fields of its own version to the end. */
  since?: number;
  /** A number with a short note of its own beside it (a lab result's method and date, §G1), asked from `noteSince`. */
  noteLabel?: string;
  noteSince?: number;
}
export interface ModuleDef {
  id: string; title: string; fields: FieldDef[];
  /** Lines the step and the report lead with, worked out from its answers (the pipe runs' connections). */
  summary?: (get: (fieldId: string) => FieldAnswer | undefined) => { label: string; value: string }[];
}

/** One answer: a value (choice, chips, number, text), three sizes, or a check's result with its note. */
export interface FieldAnswer {
  v?: string | number | string[] | null;
  dims?: { h?: number | null; w?: number | null; d?: number | null };
  how?: 'measured' | 'estimated';
  result?: CheckResult;
  note?: string;
}

export const FINDING_TYPES = ['Leak', 'Crack', 'Corrosion', 'Blockage', 'Low pressure', 'Water quality concern', 'Drain problem',
  'Electrical concern', 'Inaccessible', 'Weather exposure', 'Missing component', 'Existing damage', 'Other'] as const;
/** V10.1 CO-7b (spec §J3): what a photo shows. */
export const PHOTO_LABELS = [
  ['before', 'Before'], ['existing', 'Existing condition'], ['during', 'During'], ['after', 'After'],
  ['test', 'Test or meter reading'], ['label', 'Equipment label'], ['diagram', 'Site diagram']
] as const;
export type PhotoLabel = (typeof PHOTO_LABELS)[number][0];
export const photoLabelWords = (v: unknown): string => PHOTO_LABELS.find(([k]) => k === v)?.[1] ?? '';
/** A photo a finding refers to: kept in the job's notebook (its own id there), labelled, with when it was taken. */
export interface FindingPhoto { id: string; label: PhotoLabel | ''; takenAt: string }
export interface Finding {
  id: string;
  type: (typeof FINDING_TYPES)[number];
  where: string;
  before: 'yes' | 'no' | 'uncertain' | '';
  severity: 'low' | 'medium' | 'high' | 'unsafe' | '';
  observation: string;
  action: string;
  who: 'puriflow' | 'customer' | 'plumber' | 'electrician' | 'supplier' | '';
  quote: boolean;
  /** CO-7b (template v6): the photos that show it, and why there is none where one is needed. */
  photos?: FindingPhoto[];
  noPhotoWhy?: string;
}
/** CO-7b (spec §J3: "issue/damage … require adequate visual proof wherever safely feasible"): a finding that needs a photo
 *  — High or Unsafe, or damage of its kind — on a card of template v6 or later. */
export const PHOTO_PROOF_TYPES: readonly string[] = ['Leak', 'Crack', 'Corrosion', 'Existing damage', 'Electrical concern'];
export const findingNeedsPhoto = (f: Pick<Finding, 'severity' | 'type'>, version: number) =>
  version >= 6 && (f.severity === 'high' || f.severity === 'unsafe' || PHOTO_PROOF_TYPES.includes(f.type));

export type OutcomeCode = 'done' | 'repair-pending' | 'repair-proposed' | 'ready-to-quote' | 'supplier-design' | 'no-work' | 'measurements-incomplete' | 'lab-pending' | 'third-party'
  | 'no-access' | 'customer-away' | 'unsafe' | 'follow-up' | 'commissioned' | 'commission-partial' | 'commission-not-started';
/** since: the template version an outcome is offered from (a card keeps the outcomes of its version). */
export const CALLOUT_OUTCOMES: { v: OutcomeCode; label: string; reason: boolean; for: 'survey' | 'visit' | 'commission' | 'both'; since?: number }[] = [
  /* CO-8c (§H2): "no full-commissioning pass without documented observations" — Commissioned only with them (calloutProblems). */
  { v: 'commissioned', label: 'Commissioned — start-up and readings recorded', reason: false, for: 'commission', since: 7 },
  { v: 'commission-partial', label: 'Started — not fully commissioned', reason: true, for: 'commission', since: 7 },
  { v: 'commission-not-started', label: 'Not started — the site is not ready', reason: true, for: 'commission', since: 7 },
  { v: 'done', label: 'Done — nothing further needed', reason: false, for: 'visit' },
  { v: 'repair-pending', label: 'Assessed — repair or parts needed', reason: true, for: 'visit' },
  { v: 'repair-proposed', label: 'Repair proposed', reason: true, for: 'survey', since: 3 },
  { v: 'ready-to-quote', label: 'Survey complete — ready to quote', reason: false, for: 'survey' },
  { v: 'supplier-design', label: 'Ready for the supplier\'s design', reason: false, for: 'survey', since: 3 },
  { v: 'no-work', label: 'No work recommended', reason: true, for: 'survey', since: 3 },
  { v: 'measurements-incomplete', label: 'Measurements incomplete', reason: true, for: 'survey' },
  { v: 'lab-pending', label: 'Waiting for lab results', reason: false, for: 'both' },
  { v: 'third-party', label: 'Plumber, electrician or supplier needed', reason: true, for: 'both' },
  { v: 'no-access', label: 'Could not access', reason: true, for: 'both' },
  { v: 'customer-away', label: 'Customer not available', reason: true, for: 'both' },
  { v: 'unsafe', label: 'Unsafe to proceed', reason: true, for: 'both' },
  { v: 'follow-up', label: 'Follow-up visit needed', reason: true, for: 'both' }
];
export const outcomesFor = (purpose: CalloutPurpose, version: number = CALLOUT_TEMPLATE_VERSION) => {
  /* Stage C L1: a card kept below v7 that carries the purpose anyway is read as a visit (its steps are the plant's checks). */
  const kind = purpose === 'survey' ? 'survey' : purpose === 'commissioning' && version >= 7 ? 'commission' : 'visit';
  /* A commissioning waits on no lab: the plant is started, or what stops it is said. */
  return CALLOUT_OUTCOMES.filter((o) => (o.for === 'both' || o.for === kind) && (o.since ?? 1) <= version && !(kind === 'commission' && o.v === 'lab-pending'));
};

export interface CalloutRecord {
  template: string;
  version: number;
  answers: Record<string, FieldAnswer>;
  findings: Finding[];
  outcome?: { code: OutcomeCode | ''; reason: string; next: string };
}
export const emptyCalloutRecord = (): CalloutRecord => ({ template: CALLOUT_TEMPLATE, version: CALLOUT_TEMPLATE_VERSION, answers: {}, findings: [] });

/* ── The modules ── */
const YNU = ['Yes', 'No', 'Not known'];
const SITE: ModuleDef = {
  id: 'site', title: 'Site & source',
  fields: [
    { id: 'request', label: 'What the customer says now', kind: 'text' },
    { id: 'source', label: 'Water source', kind: 'choice', options: WATER_SOURCES.map((s) => s.label) },
    { id: 'shared', label: 'The same water feeds other systems', kind: 'choice', options: YNU },
    { id: 'property', label: 'Property', kind: 'choice', options: ['House', 'Flat / apartment', 'Business', 'Industrial'] },
    { id: 'floors', label: 'Storeys', kind: 'number' },
    { id: 'people', label: 'People using the water (estimate)', kind: 'number' },
    { id: 'access', label: 'Access to the equipment', kind: 'choice', options: ['Easy', 'Restricted', 'Not accessible'] },
    { id: 'water', label: 'Water as seen', kind: 'multi', options: ['Clear', 'Colour', 'Odour', 'Sediment', 'Staining', 'Scale', 'Low pressure'] },
    { id: 'lab', label: 'Lab report (reference and date)', kind: 'text' },
    { id: 'damage', label: 'Damage or leaks there before the visit', kind: 'choice', options: ['None seen', 'Found — see Findings', 'Not inspected'] }
  ]
};
const RO_SURVEY: ModuleDef = {
  id: 'ro-survey', title: 'RO site survey',
  fields: [
    { id: 'cabinet', label: 'Cabinet inside (height × width × depth)', kind: 'dims', unit: 'mm' },
    { id: 'door', label: 'Clear door opening', kind: 'number', unit: 'mm' },
    { id: 'obstruct', label: 'Shelves, pipes or other obstructions', kind: 'text' },
    { id: 'feed', label: 'Cold feed point', kind: 'choice', options: ['Isolation valve there', 'Needs a valve', 'Needs a plumber', 'Not accessible'] },
    { id: 'pipe', label: 'Feed pipe', kind: 'choice', options: ['Copper', 'PEX / PVC', 'Galvanised', 'Not known'] },
    { id: 'drain', label: 'Drain connection', kind: 'choice', options: ['Accessible waste', 'Needs a plumber', 'Not accessible'] },
    { id: 'tap', label: 'Drinking tap', kind: 'choice', options: ['Existing tap', 'New hole — customer agrees', 'New hole — not agreed', 'Not decided'] },
    { id: 'top', label: 'Counter top', kind: 'choice', options: ['Granite / stone', 'Wood / laminate', 'Stainless steel', 'Other'] },
    { id: 'pump', label: 'Booster pump', kind: 'choice', options: ['Needed', 'Not needed', 'Not known'] },
    { id: 'power', label: 'Power point for the pump', kind: 'choice', options: ['Within reach', 'Needs an electrician', 'None'], showIf: { field: 'pump', is: ['Needed', 'Not known'] } },
    { id: 'tank', label: 'Storage tank', kind: 'choice', options: ['Fits', 'Does not fit', 'Not needed'] },
    { id: 'inline', label: 'Positions for the extra inline filters', kind: 'text' },
    { id: 'tdsIn', label: 'TDS of the feed water (only if tested)', kind: 'number', unit: 'ppm', measuredOnly: true },
    { id: 'pressure', label: 'Feed pressure (only if measured)', kind: 'number', unit: 'bar', measuredOnly: true },
    { id: 'materials', label: 'Fittings and materials for the quote', kind: 'text' }
  ]
};
const RO_CHECK: ModuleDef = {
  id: 'ro-check', title: 'RO checks',
  fields: [
    { id: 'symptoms', label: 'What the technician found', kind: 'multi', options: ['No or low water', 'Too much water to drain', 'Leaking', 'Taste or smell',
      'High TDS reading', 'Pump not working', 'Noisy', 'Tap or tank fault', 'Drain problem', 'Nothing wrong found'] },
    { id: 'c-feed', label: 'Water reaching the unit', kind: 'check' },
    { id: 'c-pre', label: 'Pre-filters', kind: 'check' },
    { id: 'c-membrane', label: 'Membrane', kind: 'check' },
    { id: 'c-post', label: 'Post filter(s)', kind: 'check' },
    { id: 'c-housings', label: 'Housings and O-rings', kind: 'check' },
    { id: 'c-joints', label: 'Connections and tubing (the joints tested)', kind: 'check' },
    { id: 'c-tank', label: 'Tank', kind: 'check' },
    { id: 'c-pump', label: 'Pump', kind: 'check' },
    { id: 'c-tap', label: 'Tap', kind: 'check' },
    { id: 'c-drain', label: 'Drain line and saddle', kind: 'check' },
    { id: 'c-output', label: 'Water out after flushing', kind: 'check' },
    { id: 'tdsIn', label: 'TDS in (only if tested)', kind: 'number', unit: 'ppm', measuredOnly: true },
    { id: 'tdsOut', label: 'TDS out (only if tested)', kind: 'number', unit: 'ppm', measuredOnly: true },
    { id: 'pressure', label: 'Feed pressure (only if measured)', kind: 'number', unit: 'bar', measuredOnly: true },
    { id: 'age', label: 'Filter and membrane age (label or record)', kind: 'text' },
    { id: 'disturbed', label: 'What was opened, disturbed or replaced', kind: 'text' }
  ]
};
const SYSTEM_GENERAL: ModuleDef = {
  id: 'system', title: 'System check',
  fields: [
    { id: 'present', label: 'On site', kind: 'choice', options: ['Present', 'None', 'Not accessible'] },
    { id: 'model', label: 'Make, model or label', kind: 'text' },
    { id: 'c-body', label: 'Unit, housings or vessels', kind: 'check' },
    { id: 'c-joints', label: 'Connections (the joints tested)', kind: 'check' },
    { id: 'c-valves', label: 'Bypass and isolation valves', kind: 'check' },
    { id: 'last', label: 'Last service, lamp or media date (if known)', kind: 'text' },
    { id: 'defects', label: 'Visible defects (cracks, corrosion, damage)', kind: 'text' }
  ]
};

/* ── v2: whole-house filtration (§F1) — each stage its own answers: a 10" slim, a BB10, a 20" slim and a BB20 are never
   the same thing, and the stages are recorded in their order. Up to six stages; the stage fields show once the count is
   chosen. ── */
export const HOUSE_STAGE_MAX = 6;
const STAGE_COUNTS = Array.from({ length: HOUSE_STAGE_MAX }, (_, i) => String(i + 1));
export const HOUSING_KINDS = ['10" slim', '10" Big Blue (BB10)', '20" slim', '20" Big Blue (BB20)', 'Other'];
export const CARTRIDGE_KINDS = ['Sediment (PP)', 'Pleated sediment', 'Carbon block (CTO)', 'Granular carbon (GAC)', 'KDF',
  'Iron / manganese', 'Softener resin', 'Anti-scale', 'Other', 'Not known'];
function stageFields(visit: boolean): FieldDef[] {
  return Array.from({ length: HOUSE_STAGE_MAX }, (_, i) => {
    const n = i + 1;
    const g = { showIf: { field: 'stages', is: STAGE_COUNTS.slice(i) }, group: `Stage ${n}`, fold: true };
    const fields: FieldDef[] = [
      { id: `s${n}-housing`, label: `Stage ${n} — housing`, short: 'Housing', kind: 'choice', options: HOUSING_KINDS, ...g },
      { id: `s${n}-cartridge`, label: `Stage ${n} — cartridge or media`, short: 'Cartridge or media', kind: 'choice', options: CARTRIDGE_KINDS, ...g },
      { id: `s${n}-micron`, label: `Stage ${n} — micron (label)`, short: 'Micron (label)', kind: 'number', unit: 'µm', noHow: true, ...g }
    ];
    if (visit) fields.push(
      { id: `s${n}-done`, label: `Stage ${n} — this visit`, short: 'This visit', kind: 'choice', options: ['Replaced', 'Cleaned', 'Left in place', 'Not done'], ...g },
      { id: `c-s${n}`, label: `Stage ${n} — housing, O-ring and flow direction`, short: 'Housing, O-ring and flow direction', kind: 'check', ...g });
    return fields;
  }).flat();
}
const EXPOSURE = ['Indoors', 'Covered outdoors', 'Exposed — needs a cover'];
const HOUSE_SURVEY: ModuleDef = {
  id: 'house-survey', title: 'Whole-house survey',
  fields: [
    { id: 'existing', label: 'Filtration already on site', kind: 'choice', options: ['None', 'Present — see Findings', 'Not accessible'] },
    { id: 'position', label: 'Proposed position on the main line', kind: 'text' },
    { id: 'c-direction', label: 'Supply side and house side identified', kind: 'check' },
    { id: 'zone', label: 'Space for the housings (height × width × depth)', kind: 'dims', unit: 'mm' },
    { id: 'below', label: 'Clearance below the housings (to change a cartridge)', kind: 'number', unit: 'mm' },
    { id: 'straight', label: 'Straight pipe available', kind: 'number', unit: 'mm' },
    { id: 'pipeSize', label: 'Main line size', kind: 'choice', options: ['15 mm (½")', '22 mm (¾")', '28 mm (1")', '32 mm or more', 'Not known'] },
    { id: 'pipe', label: 'Main line pipe', kind: 'choice', options: ['Copper', 'PEX / PVC', 'Galvanised', 'HDPE', 'Not known'] },
    { id: 'wall', label: 'Wall or support', kind: 'choice', options: ['Solid wall', 'Needs a frame or bracket', 'No support', 'Not known'] },
    { id: 'room', label: 'Room for', kind: 'multi', options: ['Isolation valves', 'Bypass', 'Pressure gauges', 'Pressure release', 'Drain / waste'] },
    { id: 'exposure', label: 'Sun and weather', kind: 'choice', options: EXPOSURE },
    { id: 'concerns', label: 'What the water needs treating for', kind: 'multi', options: ['Sediment', 'Chlorine taste or smell', 'Iron / manganese',
      'Hardness / scale', 'Colour', 'Bacteria (UV or a lab test)', 'Not known'] },
    { id: 'peak', label: 'Peak flow the house needs', kind: 'number', unit: 'L/min' },
    { id: 'rated', label: 'Filters\' rated flow (label)', kind: 'number', unit: 'L/min', noHow: true },
    { id: 'pressure', label: 'Inlet pressure (only if measured)', kind: 'number', unit: 'bar', measuredOnly: true },
    { id: 'stages', label: 'Stages proposed', kind: 'choice', options: STAGE_COUNTS },
    ...stageFields(false),
    { id: 'materials', label: 'Fittings and materials for the quote', kind: 'text' }
  ]
};
const HOUSE_CHECK: ModuleDef = {
  id: 'house-check', title: 'Whole-house checks',
  fields: [
    { id: 'symptoms', label: 'What the technician found', kind: 'multi', options: ['Low pressure', 'Dirty or coloured water', 'Taste or smell',
      'Leaking housing or cap', 'Cracked housing', 'Blocked cartridge', 'Housings not supported', 'Sun or weather damage', 'Nothing wrong found'] },
    { id: 'stages', label: 'Stages on site', kind: 'choice', options: STAGE_COUNTS },
    ...stageFields(true),
    { id: 'c-joints', label: 'Connections worked on (leak-tested)', kind: 'check' },
    { id: 'c-valves', label: 'Isolation and bypass valves', kind: 'check' },
    { id: 'c-support', label: 'Brackets and support', kind: 'check' },
    { id: 'c-flushed', label: 'New cartridges flushed before use', kind: 'check' },
    { id: 'c-restored', label: 'Water back on to the house, no leaks seen', kind: 'check' },
    { id: 'pIn', label: 'Pressure in (only if measured)', kind: 'number', unit: 'bar', measuredOnly: true },
    { id: 'pOut', label: 'Pressure out (only if measured)', kind: 'number', unit: 'bar', measuredOnly: true },
    { id: 'c-flow', label: 'Flow to the house', kind: 'check', proof: { need: 'Give the flow reading or say how it was checked', or: ['flowOut'] } },
    { id: 'flowOut', label: 'Flow out (only if measured)', kind: 'number', unit: 'L/min', measuredOnly: true },
    { id: 'old', label: 'Old cartridges', kind: 'choice', options: ['Taken away', 'Left with the customer', 'None removed'] },
    { id: 'defects', label: 'Visible defects (cracks, corrosion, sun damage)', kind: 'text' }
  ]
};
/* ── v2: UV (§F2), its own card. Power on, no alarm, the dose checked for the model and the water tested for bacteria are
   four separate checks: a lamp that is on proves none of the others. ── */
/** Fields under one heading on the card (the report keeps each field's own label). */
const withGroup = (group: string, fields: FieldDef[]): FieldDef[] => fields.map((f) => ({ ...f, group }));
const UV_POSITION = ['Before the storage tank', 'After the storage tank', 'At the point of use', 'No tank on site'];
const UV_PRE = ['Sediment', 'Carbon', 'Softener', 'Iron removal', 'None', 'Not known'];
const UV_ACCESS = ['Yes', 'Needs a ladder or step', 'No'];
const UV_SURVEY: ModuleDef = {
  id: 'uv-survey', title: 'UV survey',
  fields: [
    { id: 'model', label: 'Proposed unit (make, model, rating)', kind: 'text' },
    { id: 'peak', label: 'Peak flow it must treat', kind: 'number', unit: 'L/min' },
    { id: 'pre', label: 'Treatment before the UV', kind: 'multi', options: UV_PRE },
    { id: 'uvt', label: 'UV transmittance (lab, only if tested)', kind: 'number', unit: '%', noHow: true },
    { id: 'position', label: 'Position', kind: 'choice', options: [...UV_POSITION, 'Not decided'] },
    { id: 'bypass', label: 'A bypass that would skip the UV', kind: 'choice', options: ['None', 'Yes — can be closed and labelled', 'Yes — cannot be closed', 'Not known'] },
    { id: 'clearance', label: 'Room to pull the lamp and sleeve', kind: 'number', unit: 'mm' },
    { id: 'mount', label: 'Mounting the maker allows', kind: 'choice', options: ['Vertical', 'Horizontal', 'Either', 'Not known'] },
    { id: 'access', label: 'Reachable for servicing', kind: 'choice', options: UV_ACCESS },
    { id: 'power', label: 'Power point', kind: 'choice', options: ['Within reach', 'Needs an electrician', 'None'] },
    { id: 'earth', label: 'Earth leakage protection', kind: 'choice', options: ['Yes', 'No', 'Not known'] },
    { id: 'exposure', label: 'Sun and weather', kind: 'choice', options: EXPOSURE }
  ]
};
const UV_CHECK: ModuleDef = {
  id: 'uv-check', title: 'UV checks',
  fields: [
    ...withGroup('The unit', [
      { id: 'model', label: 'Make, model and rating', kind: 'text' },
      { id: 'rated', label: 'Rated maximum flow (label)', kind: 'number', unit: 'L/min', noHow: true },
      { id: 'pre', label: 'Treatment before the UV', kind: 'multi', options: UV_PRE },
      { id: 'uvt', label: 'UV transmittance (lab, only if tested)', kind: 'number', unit: '%', noHow: true },
      { id: 'position', label: 'Position', kind: 'choice', options: [...UV_POSITION, 'Not known'] },
      { id: 'c-mount', label: 'Mounted as the maker says (way up, support, heat)', kind: 'check' },
      { id: 'earth', label: 'Earth leakage protection', kind: 'choice', options: ['Yes', 'No', 'Not known'] },
      { id: 'access', label: 'Reachable for servicing', kind: 'choice', options: UV_ACCESS },
      { id: 'clearance', label: 'Room to pull the lamp and sleeve', kind: 'number', unit: 'mm' },
      { id: 'exposure', label: 'Sun and weather', kind: 'choice', options: EXPOSURE }
    ]),
    ...withGroup('Lamp and controller', [
      { id: 'lampDate', label: 'Lamp fitted on (label or record)', kind: 'text' },
      { id: 'timer', label: 'Lamp timer on the controller (days left or used)', kind: 'text' },
      { id: 'lamp', label: 'Lamp', kind: 'choice', options: ['Replaced', 'Not replaced'] },
      { id: 'c-power', label: 'Power on', kind: 'check' },
      { id: 'c-alarm', label: 'Controller: no alarm or fault', kind: 'check' },
      { id: 'c-alarmTest', label: 'Alarm tested (sounds with the lamp off)', kind: 'check' },
      { id: 'sensor', label: 'UV sensor reading and unit (only if it has a sensor)', kind: 'text' },
      { id: 'c-dose', label: 'UV dose checked for this model', kind: 'check', proof: { need: 'Say how the dose was checked', or: ['sensor'] } }
    ]),
    ...withGroup('Chamber and bypass', [
      { id: 'c-sleeve', label: 'Quartz sleeve (and sensor window) clean and whole', kind: 'check' },
      { id: 'c-seals', label: 'Chamber seals (no leaks)', kind: 'check' },
      { id: 'c-bypass', label: 'Bypass closed (no untreated water passes)', kind: 'check' },
      { id: 'bypassLabel', label: 'Bypass labelled', kind: 'choice', options: ['Yes', 'No', 'No bypass'] }
    ]),
    ...withGroup('The water', [
      { id: 'c-micro', label: 'Water tested for bacteria (lab)', kind: 'check', proof: { need: 'Give the lab reference', or: ['site.lab'] } }
    ])
  ]
};

/* ── v3: a borehole (§G1–§G6) — five steps; each tank, pump, vessel and pipe run on its own under its own heading. Only
   what was seen, read off a nameplate or a document, or measured is recorded; the order of treatment is the supplier's
   design, never the app's. ── */
/** `max` copies of a set of fields — item n's ids `<prefix>n-<id>`, under the heading "<word> n", shown up to the count
 *  chosen in the module's `count`; a field's own showIf names a field of the same item (its id without the prefix). */
function repeated(prefix: string, word: string, max: number, fields: () => FieldDef[]): FieldDef[] {
  const counts = Array.from({ length: max }, (_, i) => String(i + 1));
  return Array.from({ length: max }, (_, i) => fields().map((f): FieldDef => {
    const byCount = { field: 'count', is: counts.slice(i) };
    return { ...f, id: `${prefix}${i + 1}-${f.id}`, group: `${word} ${i + 1}`, fold: true, short: f.short ?? f.label, label: `${word} ${i + 1} — ${f.short ?? f.label}`,
      showIf: f.showIf ? { field: `${prefix}${i + 1}-${f.showIf.field}`, is: f.showIf.is, and: byCount } : byCount };
  })).flat();
}
const BH_TANK_MAX = 4, BH_PUMP_MAX = 4, BH_VESSEL_MAX = 6, BH_RUN_MAX = 8;
export const VESSEL_SIZES = ['8" × 44"', '9" × 48"', '10" × 54"', '12" × 52"', '13" × 54"', '14" × 65"', '16" × 65"', '21" × 62"', '24" × 72"', 'Other'];
export const VESSEL_MEDIA = ['Katalox Media', 'GAC Coconut Carbon', 'AFM Glass Media', 'DMI-65', 'Ion Exchange Resin', 'Calcite Media — pH Correction', 'Sand / multimedia', 'Other', 'Not known'];
const count = (max: number, label: string): FieldDef => ({ id: 'count', label, kind: 'choice', options: Array.from({ length: max }, (_, i) => String(i + 1)) });
const BH_LAB_SHOWN = { field: 'lab', is: ['Results here'] };
const LAB_GROUP = 'Lab results, as on the report';
const labNum = (id: string, label: string, unit?: string): FieldDef =>
  ({ id: `r-${id}`, label: `${label} (lab)`, short: label, kind: 'number', ...(unit ? { unit } : {}), noHow: true, showIf: BH_LAB_SHOWN, group: LAB_GROUP,
    /* CO-5 (§G1): each result with its own method and date, as on the report. */
    noteLabel: 'Method and date', noteSince: 5 });
const BH_SOURCE: ModuleDef = {
  id: 'bh-source', title: 'Source and lab',
  fields: [
    ...([
      { id: 'position', label: 'Borehole position', kind: 'text' },
      { id: 'kind', label: 'Installation', kind: 'choice', options: ['Submersible pump', 'Surface pump', 'Hand pump', 'Not known'] },
      { id: 'feeds', label: 'The borehole feeds', kind: 'multi', options: ['A tank', 'Treatment', 'The house directly', 'Irrigation', 'Pool', 'Not known'] },
      { id: 'blend', label: 'Mixed with municipal water', kind: 'choice', options: ['No', 'Yes — before treatment', 'Yes — after treatment', 'Not known'] },
      { id: 'c-head', label: 'Wellhead sealed and covered, water drains away from it', kind: 'check' },
      { id: 'near', label: 'Septic tank, sewer or animals near the borehole', kind: 'choice', options: ['None seen', 'Yes — see Findings', 'Not checked'] },
      { id: 'yield', label: 'Yield and water levels (only from a document or a pump test)', kind: 'text' }
    ] as FieldDef[]).map((f) => ({ ...f, group: 'The borehole' })),
    ...([
      { id: 'lab', label: 'Lab analysis of the borehole water', kind: 'choice', options: ['Results here', 'Sample taken — waiting', 'Not taken yet', 'Not known'] },
      { id: 'labRef', label: 'Lab, reference and date', kind: 'text', showIf: { field: 'lab', is: ['Results here', 'Sample taken — waiting'] } },
      { id: 'sample', label: 'Where the sample was taken', kind: 'multi', options: ['At the borehole', 'Raw tank', 'After treatment', 'A tap'],
        showIf: { field: 'lab', is: ['Results here', 'Sample taken — waiting'] } }
    ] as FieldDef[]).map((f) => ({ ...f, group: 'Lab' })),
    labNum('ph', 'pH'), labNum('tds', 'TDS', 'mg/L'),
    labNum('ec', 'Conductivity'),
    { id: 'r-ecUnit', label: 'Conductivity unit (as on the report)', short: 'Conductivity unit', kind: 'choice', options: ['mS/m', 'µS/cm'], showIf: BH_LAB_SHOWN, group: LAB_GROUP },
    labNum('hardness', 'Hardness', 'mg/L CaCO₃'), labNum('alkalinity', 'Alkalinity', 'mg/L CaCO₃'), labNum('turbidity', 'Turbidity', 'NTU'),
    labNum('iron', 'Iron', 'mg/L'), labNum('manganese', 'Manganese', 'mg/L'), labNum('nitrate', 'Nitrate', 'mg/L'), labNum('fluoride', 'Fluoride', 'mg/L'),
    labNum('sodium', 'Sodium', 'mg/L'), labNum('chloride', 'Chloride', 'mg/L'), labNum('sulfate', 'Sulfate', 'mg/L'), labNum('arsenic', 'Arsenic', 'µg/L'),
    { id: 'r-micro', label: 'Bacteria (E. coli, coliforms) as reported', short: 'Bacteria (E. coli, coliforms)', kind: 'text', showIf: BH_LAB_SHOWN, group: LAB_GROUP },
    { id: 'r-other', label: 'Other results and the methods on the report', short: 'Other results and methods', kind: 'text', showIf: BH_LAB_SHOWN, group: LAB_GROUP }
  ]
};
const BH_TANKS: ModuleDef = {
  id: 'bh-tanks', title: 'Tanks',
  fields: [
    count(BH_TANK_MAX, 'Tanks'),
    ...repeated('t', 'Tank', BH_TANK_MAX, () => [
      { id: 'holds', label: 'Holds', kind: 'choice', options: ['Raw water', 'Treated water', 'Municipal water', 'Mixed', 'Not known'] },
      { id: 'state', label: 'Existing or proposed', kind: 'choice', options: ['Existing', 'Proposed'] },
      { id: 'litres', label: 'Capacity', kind: 'number', unit: 'L' },
      { id: 'water', label: 'Water in it now', kind: 'choice', options: ['Full', 'About half', 'Low', 'Empty', 'Not seen'] },
      { id: 'material', label: 'Material', kind: 'choice', options: ['Plastic', 'Concrete', 'Steel', 'Fibreglass', 'Other'] },
      { id: 'place', label: 'Stands', kind: 'choice', options: ['On the ground', 'On a stand', 'On the roof', 'Underground'] },
      /* §G2: a stand's or roof's load is a contractor's to check — recorded as a referral, never passed here. */
      { id: 'load', label: 'Stand or roof load', kind: 'choice', options: ['Contractor to check — see Findings', 'Already checked (document)'],
        showIf: { field: 'place', is: ['On a stand', 'On the roof'] } },
      { id: 'level', label: 'Level control', kind: 'choice', options: ['Float valve', 'Float switch', 'Level sensor', 'None', 'Not known'] },
      { id: 'overflow', label: 'Overflow', kind: 'choice', options: ['Piped away', 'Spills on site', 'None', 'Not known'] },
      { id: 'outlet', label: 'Outlet isolation valve', kind: 'choice', options: ['Fitted', 'Not fitted', 'Not known'] },
      { id: 'access', label: 'Access to clean it', kind: 'choice', options: ['Easy', 'Restricted', 'None'] },
      /* CO-5 (§G2): whether a pump can draw from it — the outlet's height and size, sediment at the bottom. */
      { id: 'suction', label: 'Suits a pump drawing from it (outlet height and size, sediment)', short: 'Suits a pump drawing from it', kind: 'choice',
        options: ['Yes', 'No — see Findings', 'Not checked'], since: 5 },
      { id: 'c-clean', label: 'Lid sealed, inside clean, nothing getting in', kind: 'check' }
    ])
  ]
};
const BH_PUMPS: ModuleDef = {
  id: 'bh-pumps', title: 'Pumps',
  fields: [
    count(BH_PUMP_MAX, 'Pumps'),
    ...repeated('p', 'Pump', BH_PUMP_MAX, () => [
      { id: 'job', label: 'Its job', kind: 'choice', options: ['Borehole → tank', 'Tank → treatment', 'Treatment → clean tank', 'Clean tank → house', 'Backwash', 'Other'] },
      { id: 'where', label: 'Where it is installed', kind: 'text' },
      { id: 'make', label: 'Make and model (nameplate)', kind: 'text' },
      { id: 'kw', label: 'Power (nameplate)', kind: 'number', unit: 'kW', noHow: true },
      { id: 'duty', label: 'Rated duty (nameplate: flow at head)', kind: 'text' },
      { id: 'phase', label: 'Supply', kind: 'choice', options: ['Single phase', 'Three phase', 'Not known'] },
      { id: 'control', label: 'Control', kind: 'choice', options: ['Pressure switch', 'Pressure controller / VSD', 'Float switch', 'Manual', 'Not known'] },
      { id: 'dry', label: 'Dry-run protection', kind: 'choice', options: ['Fitted', 'Not fitted', 'Not known'] },
      { id: 'valves', label: 'Isolation valves and strainer', kind: 'choice', options: ['Both fitted', 'Isolation only', 'None', 'Not known'] },
      /* CO-5 (§G3): which side the water comes in and goes out, their sizes, the direction of flow. */
      { id: 'ports', label: 'Suction and discharge (sides, sizes, direction of flow)', short: 'Suction and discharge', kind: 'text', since: 5 },
      { id: 'vessel', label: 'Pressure vessel', kind: 'choice', options: ['Fitted', 'Not fitted', 'Not needed'] },
      { id: 'precharge', label: 'Pressure vessel pre-charge (only if measured)', kind: 'number', unit: 'bar', measuredOnly: true, showIf: { field: 'vessel', is: ['Fitted'] } },
      { id: 'pressure', label: 'Pressure (only if measured)', kind: 'number', unit: 'bar', measuredOnly: true },
      { id: 'flow', label: 'Flow (only if measured)', kind: 'number', unit: 'L/min', measuredOnly: true },
      { id: 'c-run', label: 'Runs, no leaks, non-return valve holds', kind: 'check' },
      /* §G3: what was seen — electrical work is a qualified electrician's (Findings → Electrician). */
      { id: 'c-power', label: 'Cable, power point and cover as seen (not an electrical test)', kind: 'check' }
    ])
  ]
};
function bhVessels(visit: boolean): ModuleDef {
  const ALL = 'All the vessels';
  return {
    id: visit ? 'bh-vessels-check' : 'bh-vessels', title: 'Vessels',
    fields: [count(BH_VESSEL_MAX, 'Vessels'),
      ...repeated('v', 'Vessel', BH_VESSEL_MAX, () => [
        { id: 'state', label: 'Existing or proposed', kind: 'choice', options: ['Existing', 'Proposed'] },
        { id: 'size', label: 'Size (on the vessel)', kind: 'choice', options: VESSEL_SIZES },
        { id: 'sizeOther', label: 'The size', kind: 'text', showIf: { field: 'size', is: ['Other'] } },
        { id: 'media', label: 'Media', kind: 'choice', options: VESSEL_MEDIA },
        { id: 'mediaOther', label: 'The media', kind: 'text', showIf: { field: 'media', is: ['Other'] } },
        /* CO-5 (§G4): the media's brand apart from the vessel's make. */
        { id: 'mediaBrand', label: 'Media brand (only if known)', kind: 'text', since: 5 },
        { id: 'qty', label: 'Media quantity (only if known)', kind: 'text' },
        { id: 'valve', label: 'Valve', kind: 'choice', options: ['Manual filter', 'Automatic backwash', 'Softener (regenerates)', 'Not known'] },
        { id: 'head', label: 'Vessel and valve make and model', kind: 'text' },
        /* Settings on a valve that has them; salt and the brine tank only on a softener (never on a filter, §G4). */
        { id: 'settings', label: 'Controller settings as read', kind: 'text', showIf: { field: 'valve', is: ['Automatic backwash', 'Softener (regenerates)'] } },
        { id: 'age', label: 'Media age (only if known)', kind: 'text' },
        { id: 'salt', label: 'Salt', kind: 'choice', options: ['Enough', 'Low', 'Empty'], showIf: { field: 'valve', is: ['Softener (regenerates)'] } },
        { id: 'c-brine', label: 'Brine tank, injector and drain', kind: 'check', showIf: { field: 'valve', is: ['Softener (regenerates)'] } },
        { id: 'pressure', label: 'Pressure (only if a gauge)', kind: 'number', unit: 'bar', measuredOnly: true },
        { id: 'c-body', label: 'Vessel, base and valve: no cracks, no leaks', kind: 'check' },
        /* Never tested on a survey (§G4: "don't automatically test backwash on a survey-only job"). */
        ...(visit ? [{ id: 'c-cycle', label: 'Backwash or regeneration cycle', kind: 'check' as const }] : [])
      ]),
      ...([
        { id: 'drain', label: 'Backwash drain', kind: 'choice', options: ['Drain on site', 'Long run to a drain', 'No drain', 'Not known'] },
        { id: 'drainM', label: 'Distance to the drain', kind: 'number', unit: 'm' },
        { id: 'drainOk', label: 'The drain takes a backwash', kind: 'choice', options: ['Yes', 'No', 'Not known'] },
        { id: 'supply', label: 'Water supply for a backwash', kind: 'choice', options: ['Enough', 'Not enough', 'Not known'] },
        { id: 'bypass', label: 'Bypass and isolation valves', kind: 'choice', options: ['Fitted', 'Not fitted', 'Not known'] },
        { id: 'ports', label: 'Sample points and gauges', kind: 'choice', options: ['Fitted', 'Planned', 'None'] },
        { id: 'space', label: 'Space to service and replace media', kind: 'choice', options: ['Enough', 'Tight', 'Not enough'] },
        { id: 'shelter', label: 'Sun, weather and flooding', kind: 'choice', options: [...EXPOSURE, 'Floods — see Findings'] }
      ] as FieldDef[]).map((f) => ({ ...f, group: ALL }))]
  };
}
const BH_PIPES: ModuleDef = {
  id: 'bh-pipes', title: 'Pipe runs',
  fields: [
    count(BH_RUN_MAX, 'Pipe runs'),
    ...repeated('r', 'Run', BH_RUN_MAX, () => [
      { id: 'from', label: 'From', kind: 'ref' },
      { id: 'to', label: 'To', kind: 'ref' },
      { id: 'length', label: 'Length', kind: 'number', unit: 'm' },
      { id: 'dir', label: 'Height', kind: 'choice', options: ['Level', 'Goes up', 'Goes down'] },
      { id: 'height', label: 'Height difference', kind: 'number', unit: 'm', showIf: { field: 'dir', is: ['Goes up', 'Goes down'] } },
      { id: 'size', label: 'Pipe size', kind: 'choice', options: ['20 mm', '25 mm', '32 mm', '40 mm', '50 mm', 'Not known'] },
      { id: 'material', label: 'Pipe', kind: 'choice', options: ['HDPE', 'PVC', 'Copper', 'Galvanised', 'Not known'] },
      { id: 'state', label: 'Existing or proposed', kind: 'choice', options: ['Existing', 'Proposed'] },
      { id: 'route', label: 'Route', kind: 'choice', options: ['Indoors', 'Outdoors', 'Buried', 'Not accessible'] },
      { id: 'cross', label: 'Crossings or obstructions', kind: 'text' },
      { id: 'fittings', label: 'Fittings, bends and valves needed', kind: 'text' }
    ]),
    ...([
      { id: 'vehicle', label: 'Delivery access for tanks and vessels', kind: 'choice', options: ['Easy', 'Restricted', 'No vehicle access'] },
      { id: 'power', label: 'Safe route for power', kind: 'text' },
      { id: 'slope', label: 'Slope, flooding or overflow risk', kind: 'choice', options: ['None seen', 'Yes — see Findings'] },
      { id: 'theft', label: 'Theft risk', kind: 'choice', options: ['Low', 'High — needs a cage or lock', 'Not known'] },
      { id: 'peak', label: 'Peak water use', kind: 'number', unit: 'L/min' },
      { id: 'alternatives', label: 'Other ways it could be laid out (for the supplier)', kind: 'text' }
    ] as FieldDef[]).map((f) => ({ ...f, group: 'The site' }))
  ],
  /* The connections as recorded, one per run — what was measured, never a treatment order the app made up (§G5, L3). */
  summary: (get) => {
    const k = Number(get('count')?.v ?? 0) || 0;
    return Array.from({ length: Math.min(k, BH_RUN_MAX) }, (_, i) => i + 1).flatMap((n) => {
      const g = (id: string) => get(`r${n}-${id}`);
      const from = g('from')?.v, to = g('to')?.v;
      if (!from || !to) return [];
      const len = typeof g('length')?.v === 'number' ? ` · ${g('length')!.v} m${g('length')!.how ? ` (${g('length')!.how})` : ''}` : '';
      const dir = String(g('dir')?.v ?? ''), h = g('height')?.v;
      const rise = dir === 'Goes up' || dir === 'Goes down' ? ` · ${dir === 'Goes up' ? 'up' : 'down'}${typeof h === 'number' ? ` ${h} m` : ''}` : '';
      return [{ label: `Connection ${n}`, value: `${from} → ${to}${len}${rise}${g('state')?.v === 'Proposed' ? ' · proposed' : ''}`.slice(0, 600) }];
    });
  }
};
const BH_VESSELS_SURVEY = bhVessels(false), BH_VESSELS_CHECK = bhVessels(true);

/* ── v4: a commercial RO plant (§H1) — not a copy of the domestic RO. Only what was measured, with its units and the test
   conditions; the app works out no recovery, rejection, limit or output promise (§H1: "do not invent"). Commissioning
   (§H2) is a visit of its own (v7, below). ── */
const RO_COM_SURVEY: ModuleDef = {
  id: 'roc-survey', title: 'Commercial RO survey',
  fields: [
    ...([
      { id: 'need', label: 'Product water needed', kind: 'number', unit: 'L/h' },
      { id: 'hours', label: 'Hours it runs a day', kind: 'number', unit: 'h', noHow: true },
      { id: 'peak', label: 'Peak demand', kind: 'number', unit: 'L/h' },
      { id: 'future', label: 'Future expansion', kind: 'text' },
      { id: 'storage', label: 'Storage and distribution', kind: 'text' }
    ] as FieldDef[]).map((f) => ({ ...f, group: 'Demand' })),
    ...([
      { id: 'space', label: 'Floor space (height × width × depth)', kind: 'dims', unit: 'mm' },
      { id: 'aisles', label: 'Service access around it', kind: 'choice', options: ['Enough', 'Tight', 'Not enough'] },
      { id: 'power', label: 'Power', kind: 'choice', options: ['Single phase', 'Three phase', 'Not known'] },
      { id: 'drain', label: 'Drain for the reject water', kind: 'choice', options: ['Available', 'Needs work', 'None'] },
      { id: 'rejectTo', label: 'Where the reject water goes', kind: 'text' },
      { id: 'estop', label: 'Emergency stop and isolation', kind: 'choice', options: ['Fitted', 'Needed', 'Not known'] },
      { id: 'cip', label: 'Access for cleaning (CIP)', kind: 'choice', options: ['Enough', 'Tight', 'None'] },
      { id: 'pSupply', label: 'Feed supply pressure (only if measured)', kind: 'number', unit: 'bar', measuredOnly: true }
    ] as FieldDef[]).map((f) => ({ ...f, group: 'The site' })),
    ...([
      { id: 'lab', label: 'Lab analysis of the feed water', kind: 'choice', options: ['Results here', 'Sample taken — waiting', 'Not taken yet', 'Not known'] },
      { id: 'labRef', label: 'Lab, reference and date', kind: 'text', showIf: { field: 'lab', is: ['Results here', 'Sample taken — waiting'] } },
      { id: 'seasonal', label: 'The water changes with the season', kind: 'choice', options: ['Yes', 'No', 'Not known'] },
      { id: 'pre', label: 'Treatment before the RO (as designed)', kind: 'multi', options: ['Sediment', 'Carbon', 'Softener', 'Anti-scalant', 'Iron removal', 'UV', 'None', 'Not known'] },
      { id: 'fouling', label: 'Fouling or scaling risk', kind: 'choice', options: ['Low', 'Possible — supplier to review', 'Not known'] },
      { id: 'tds', label: 'Feed TDS (only if tested)', kind: 'number', unit: 'mg/L', measuredOnly: true },
      { id: 'ec', label: 'Feed conductivity (only if tested)', kind: 'number', unit: 'µS/cm', measuredOnly: true },
      { id: 'temp', label: 'Feed temperature (only if measured)', kind: 'number', unit: '°C', measuredOnly: true },
      { id: 'context', label: 'Where and how the feed readings were taken', kind: 'text' }
    ] as FieldDef[]).map((f) => ({ ...f, group: 'The water' })),
    ...([
      { id: 'existing', label: 'Already on site', kind: 'multi', options: ['Feed tank', 'Raw-water pump', 'Pre-filtration', 'High-pressure pump', 'Membranes', 'Control panel', 'Permeate tank', 'None'] },
      { id: 'existingNotes', label: 'What is there (makes, sizes, condition)', kind: 'text' },
      { id: 'materials', label: 'What the quote needs', kind: 'text' }
    ] as FieldDef[]).map((f) => ({ ...f, group: 'Equipment' }))
  ]
};
const RO_COM_CHECK: ModuleDef = {
  id: 'roc-check', title: 'Commercial RO checks',
  fields: [
    { id: 'symptoms', label: 'What the technician found', kind: 'multi', options: ['Low output', 'High conductivity', 'High pressure drop', 'Pump fault',
      'Alarm on the panel', 'Leaks', 'Reject not flowing', 'Nothing wrong found'] },
    { id: 'alarm', label: 'Alarm or message on the panel', kind: 'text' },
    { id: 'runHours', label: 'Run hours (meter)', kind: 'number', unit: 'h', noHow: true },
    /* §H1 "observed vs proposed": the plant's own figures beside what was read. */
    { id: 'design', label: 'Design figures (nameplate or document)', kind: 'text' },
    ...([
      { id: 'pPreIn', label: 'Before the cartridge filters', kind: 'number', unit: 'bar', measuredOnly: true },
      { id: 'pPreOut', label: 'After the cartridge filters', kind: 'number', unit: 'bar', measuredOnly: true },
      { id: 'pFeed', label: 'Feed (membranes in)', kind: 'number', unit: 'bar', measuredOnly: true },
      { id: 'pConc', label: 'Concentrate (membranes out)', kind: 'number', unit: 'bar', measuredOnly: true },
      { id: 'pPerm', label: 'Permeate', kind: 'number', unit: 'bar', measuredOnly: true }
    ] as FieldDef[]).map((f) => ({ ...f, label: `Pressure: ${f.label} (only if measured)`, short: f.label, group: 'Pressures, only if measured' })),
    ...([
      { id: 'qFeed', label: 'Feed', kind: 'number', unit: 'L/h', measuredOnly: true },
      { id: 'qPerm', label: 'Permeate', kind: 'number', unit: 'L/h', measuredOnly: true },
      { id: 'qConc', label: 'Concentrate', kind: 'number', unit: 'L/h', measuredOnly: true },
      { id: 'ecFeed', label: 'Feed conductivity', kind: 'number', unit: 'µS/cm', measuredOnly: true },
      { id: 'ecPerm', label: 'Permeate conductivity', kind: 'number', unit: 'µS/cm', measuredOnly: true },
      { id: 'ecConc', label: 'Concentrate conductivity', kind: 'number', unit: 'µS/cm', measuredOnly: true },
      { id: 'temp', label: 'Feed temperature', kind: 'number', unit: '°C', measuredOnly: true },
      { id: 'sdi', label: 'SDI', kind: 'number', measuredOnly: true },
      { id: 'context', label: 'How the readings were taken (how long it ran, valves set)', kind: 'text' }
    ] as FieldDef[]).map((f) => ({ ...f, label: f.kind === 'number' ? `${f.label} (only if measured)` : f.label, short: f.label, group: 'Flows and water, only if measured' })),
    ...([
      { id: 'c-feedpump', label: 'Raw-water (feed) pump', kind: 'check' },
      { id: 'c-pre', label: 'Pre-filtration', kind: 'check' },
      { id: 'c-antiscalant', label: 'Anti-scalant dosing', kind: 'check' },
      { id: 'c-hpp', label: 'High-pressure pump', kind: 'check' },
      { id: 'c-membranes', label: 'Membrane housings (no leaks)', kind: 'check' },
      { id: 'c-panel', label: 'Control panel, instruments and alarms', kind: 'check' },
      { id: 'c-tanks', label: 'Feed and permeate tanks, level controls', kind: 'check' },
      { id: 'c-reject', label: 'Reject line and drain', kind: 'check' },
      { id: 'c-cip', label: 'Cleaning (CIP) connections', kind: 'check' },
      { id: 'c-power', label: 'Power and emergency stop as seen (not an electrical test)', kind: 'check' }
    ] as FieldDef[]).map((f) => ({ ...f, group: 'Checks' })),
    { id: 'elements', label: 'Membranes: count, model and age (label or record)', kind: 'text', group: 'What was done' },
    { id: 'disturbed', label: 'What was opened, cleaned or replaced', kind: 'text', group: 'What was done' }
  ]
};
/* ── v7 (CO-8c): a commercial RO plant's commissioning (spec §H2), apart from its survey. The checks before starting, a
   start-up by the manufacturer's own procedure, the baseline readings as measured (the benchmark later readings are held
   to: FilmTec's start-up report), the reject and recovery only if tested, and who it was handed over to. The app works
   out nothing (no recovery, rejection or limit of its own); what is still to do is a finding, with who does it. ── */
export const COMMISSION_GRADUAL = 'Gradually, by the manufacturer’s procedure';
/** The readings a Commissioned plant needs (pressures, flows, conductivity, temperature: what a later reading is read against). */
export const COMMISSION_BASELINE: readonly string[] = ['pFeed', 'pConc', 'qPerm', 'qConc', 'ecFeed', 'ecPerm', 'temp'];
const RO_COM_COMMISSION: ModuleDef = {
  id: 'roc-commission', title: 'Commissioning',
  fields: [
    ...([
      { id: 'c-piping', label: 'Piping and valves connected as designed' },
      { id: 'c-pretreat', label: 'Feed water and pre-treatment ready (rinsed before the membranes)' },
      { id: 'c-instruments', label: 'Instruments calibrated, or their status known' },
      { id: 'c-interlocks', label: 'Low-pressure and tank-level switches stop the pumps' },
      { id: 'c-electrical', label: 'Electrical controls and emergency stop as seen (not an electrical test)' },
      { id: 'c-drain', label: 'Drain and reject line clear and reachable' }
    ].map((f) => ({ ...f, kind: 'check' as const, group: 'Before starting' }))),
    { id: 'instruments', label: 'Instruments and their calibration (which, when)', kind: 'text', group: 'Before starting' },
    { id: 'sdi', label: 'Feed SDI before starting (only if measured)', kind: 'number', measuredOnly: true, group: 'Before starting' },
    { id: 'startup', label: 'How it was started', kind: 'choice', options: [COMMISSION_GRADUAL, 'Not started'], group: 'Start-up' },
    { id: 'procedure', label: 'Procedure followed (document and revision)', kind: 'text', group: 'Start-up', showIf: { field: 'startup', is: [COMMISSION_GRADUAL] } },
    { id: 'ranFor', label: 'Ran for before the readings', kind: 'number', unit: 'min', noHow: true, group: 'Start-up', showIf: { field: 'startup', is: [COMMISSION_GRADUAL] } },
    ...([
      { id: 'pFeed', label: 'Feed pressure (membranes in)', unit: 'bar' },
      { id: 'pConc', label: 'Concentrate pressure', unit: 'bar' },
      { id: 'pPerm', label: 'Permeate pressure', unit: 'bar' },
      { id: 'qPerm', label: 'Permeate flow', unit: 'L/h' },
      { id: 'qConc', label: 'Concentrate flow', unit: 'L/h' },
      { id: 'ecFeed', label: 'Feed conductivity', unit: 'µS/cm' },
      { id: 'ecPerm', label: 'Permeate conductivity', unit: 'µS/cm' },
      { id: 'temp', label: 'Feed temperature', unit: '°C' }
    ].map((f) => ({ ...f, kind: 'number' as const, measuredOnly: true, label: `${f.label} (only if measured)`, short: f.label,
      group: 'Baseline readings', showIf: { field: 'startup', is: [COMMISSION_GRADUAL] } }))),
    { id: 'context', label: 'How the readings were taken (valves set, tank levels)', kind: 'text', group: 'Baseline readings', showIf: { field: 'startup', is: [COMMISSION_GRADUAL] } },
    { id: 'rejectTo', label: 'Where the reject water goes', kind: 'text', group: 'Reject and recovery' },
    { id: 'c-reject', label: 'Reject disposal (as tested)', kind: 'check', group: 'Reject and recovery' },
    { id: 'recovery', label: 'Water recovery as tested (only if tested)', kind: 'number', unit: '%', measuredOnly: true, short: 'Water recovery as tested', group: 'Reject and recovery' },
    { id: 'handedTo', label: 'Handed over to (name and role)', kind: 'text', group: 'Hand-over' },
    { id: 'shown', label: 'Shown how to run and stop it', kind: 'choice', options: ['Yes', 'No — see findings', 'Not handed over yet'], group: 'Hand-over' },
    { id: 'left', label: 'Left on site', kind: 'multi', options: ['Operating manual', 'Start-up record', 'Service schedule', 'None'], group: 'Hand-over' }
  ]
};
/* ── v4: a dispenser seen on a call-out (§I.4: an on-site visit, not the workshop's test). Hot, cold and ambient are checked
   only where the unit has them; electrical points as seen, never certified; taking it to the workshop is the office's book-in. ── */
const DISPENSER_VISIT: ModuleDef = {
  id: 'disp-visit', title: 'Dispenser',
  fields: [
    { id: 'model', label: 'Make and model', kind: 'text' },
    { id: 'serial', label: 'Serial number', kind: 'text' },
    { id: 'has', label: 'What it has', kind: 'multi', options: ['Hot', 'Cold', 'Ambient', 'Bottom-load pump'] },
    { id: 'complaint', label: 'What the customer reports', kind: 'text' },
    { id: 'c-hot', label: 'Hot water', kind: 'check', showIf: { field: 'has', is: ['Hot'] } },
    { id: 'c-lock', label: 'Child lock on the hot tap', kind: 'check', showIf: { field: 'has', is: ['Hot'] } },
    { id: 'c-cold', label: 'Cold water', kind: 'check', showIf: { field: 'has', is: ['Cold'] } },
    { id: 'c-ambient', label: 'Ambient water', kind: 'check', showIf: { field: 'has', is: ['Ambient'] } },
    { id: 'c-pump', label: 'Bottom-load pump', kind: 'check', showIf: { field: 'has', is: ['Bottom-load pump'] } },
    { id: 'c-taps', label: 'Taps (no drips)', kind: 'check' },
    { id: 'c-leaks', label: 'No leaks at the points checked', kind: 'check' },
    { id: 'c-electrical', label: 'Plug, cable and switch as seen (not an electrical test)', kind: 'check' },
    { id: 'c-clean', label: 'Clean inside and out', kind: 'check' },
    { id: 'done', label: 'Done on site', kind: 'choice', options: ['Nothing', 'Cleaned and sanitised', 'Part replaced (see parts)', 'Taken to the workshop'] },
    /* §I.1: what leaves the site is recorded as it left — the office books it in (Service Book → Book a dispenser in). */
    { id: 'condition', label: 'Its condition when taken (scratches, dents, parts missing)', kind: 'text', showIf: { field: 'done', is: ['Taken to the workshop'] } },
    { id: 'accessories', label: 'Taken with it (bottle, drip tray, cable)', kind: 'text', showIf: { field: 'done', is: ['Taken to the workshop'] } },
    { id: 'seen', label: 'The customer saw it taken', kind: 'choice', options: ['Yes', 'No — not present'], showIf: { field: 'done', is: ['Taken to the workshop'] } }
  ]
};
/* A dispenser to be placed (a survey): where it will stand and what it needs — never an existing unit's checks. */
const DISPENSER_SURVEY: ModuleDef = {
  id: 'disp-survey', title: 'Dispenser survey',
  fields: [
    { id: 'model', label: 'Proposed unit', kind: 'text' },
    { id: 'supply', label: 'Supplied by', kind: 'choice', options: ['Bottle on top', 'Bottle below (pump)', 'Plumbed in'] },
    { id: 'water', label: 'Water point', kind: 'choice', options: ['Within reach', 'Needs a plumber'], showIf: { field: 'supply', is: ['Plumbed in'] } },
    { id: 'drain', label: 'Drain', kind: 'choice', options: ['Within reach', 'Needs a plumber', 'Not needed'], showIf: { field: 'supply', is: ['Plumbed in'] } },
    { id: 'power', label: 'Power point', kind: 'choice', options: ['Within reach', 'Needs an electrician'] },
    { id: 'where', label: 'Where it will stand', kind: 'text' }
  ]
};
export const CALLOUT_MODULES: Record<string, ModuleDef> = { site: SITE, 'ro-survey': RO_SURVEY, 'ro-check': RO_CHECK, system: SYSTEM_GENERAL,
  'house-survey': HOUSE_SURVEY, 'house-check': HOUSE_CHECK, 'uv-survey': UV_SURVEY, 'uv-check': UV_CHECK,
  'bh-source': BH_SOURCE, 'bh-tanks': BH_TANKS, 'bh-pumps': BH_PUMPS, 'bh-vessels': BH_VESSELS_SURVEY, 'bh-vessels-check': BH_VESSELS_CHECK, 'bh-pipes': BH_PIPES,
  'roc-survey': RO_COM_SURVEY, 'roc-check': RO_COM_CHECK, 'roc-commission': RO_COM_COMMISSION, 'disp-visit': DISPENSER_VISIT, 'disp-survey': DISPENSER_SURVEY };

/** The steps for one system at a version: an RO, a whole house and a UV their own (survey or checks by purpose); a borehole
 *  five (v3); a commercial RO plant its survey or checks and a dispenser its own (v4); any other the general check. */
function modulesFor(kind: CalloutSystemKind, purpose: CalloutPurpose, version: number): ModuleDef[] {
  const survey = purpose === 'survey';
  if (kind === 'ro') return [survey ? RO_SURVEY : RO_CHECK];
  if (version >= 2 && kind === 'house') return [survey ? HOUSE_SURVEY : HOUSE_CHECK];
  if (version >= 2 && kind === 'uv') return [survey ? UV_SURVEY : UV_CHECK];
  if (version >= 3 && kind === 'borehole') return [BH_SOURCE, BH_TANKS, BH_PUMPS, survey ? BH_VESSELS_SURVEY : BH_VESSELS_CHECK, BH_PIPES];
  if (version >= 7 && kind === 'ro-commercial' && purpose === 'commissioning') return [RO_COM_COMMISSION];
  if (version >= 4 && kind === 'ro-commercial') return [survey ? RO_COM_SURVEY : RO_COM_CHECK];
  if (version >= 4 && kind === 'dispenser') return [survey ? DISPENSER_SURVEY : DISPENSER_VISIT];
  return [SYSTEM_GENERAL];
}

/** The card's modules for a brief: Site & source, then each system's (an id of its own: `<module>:<system id>`), as the
 *  record's version has them. `step` is the short name for the steps across the top (a system's name, or, when it has more
 *  than one step, its name and the step's). */
/** A module as a card of this version asks it: a field asked from a later version left out, a note asked later dropped. */
function forVersion(def: ModuleDef, version: number): ModuleDef {
  if (!def.fields.some((f) => (f.since ?? 1) > version || (f.noteLabel && (f.noteSince ?? 1) > version))) return def;
  return { ...def, fields: def.fields.filter((f) => (f.since ?? 1) <= version)
    .map((f) => (f.noteLabel && (f.noteSince ?? 1) > version ? { ...f, noteLabel: undefined, noteSince: undefined } : f)) };
}
export function calloutModules(brief: CalloutBrief, version: number = CALLOUT_TEMPLATE_VERSION): { key: string; title: string; step: string; def: ModuleDef; system?: CalloutBrief['systems'][number] }[] {
  const out: { key: string; title: string; step: string; def: ModuleDef; system?: CalloutBrief['systems'][number] }[] = [{ key: 'site', title: SITE.title, step: SITE.title, def: forVersion(SITE, version) }];
  for (const s of brief.systems) {
    const defs = modulesFor(s.kind, brief.purpose, version).map((d) => forVersion(d, version));
    for (const def of defs) out.push({ key: `${def.id}:${s.id}`, title: `${s.label} — ${def.title}`, step: defs.length > 1 ? `${s.label}: ${def.title}` : s.label, def, system: s });
  }
  return out;
}

/** What a pipe run can start or end at, on this system (§G5): the source, each tank, pump and vessel counted on the card,
 *  the other systems booked, and where the water goes. */
export function calloutRefs(brief: CalloutBrief, systemId: string, answers: Record<string, FieldAnswer>, opts: { all?: boolean } = {}): string[] {
  /* Stage C (CO-3 B1): a count is read only as one of its own choices ("1" … the most), never any number sent — and with
     `all`, every end the card could ever offer (the server's check, so the phone and the server keep the same answers). */
  const n = (mod: string, max: number) => {
    if (opts.all) return max;
    const v = String(answers[answerKey(`${mod}:${systemId}`, 'count')]?.v ?? '');
    return /^[1-9]$/.test(v) && Number(v) <= max ? Number(v) : 0;
  };
  const range = (word: string, k: number) => Array.from({ length: k }, (_, i) => `${word} ${i + 1}`);
  return ['Borehole', 'Municipal supply', ...range('Tank', n('bh-tanks', BH_TANK_MAX)), ...range('Pump', n('bh-pumps', BH_PUMP_MAX)),
    ...range('Vessel', Math.max(n('bh-vessels', BH_VESSEL_MAX), n('bh-vessels-check', BH_VESSEL_MAX))),
    ...brief.systems.filter((x) => x.id !== systemId).map((x) => x.label), 'House', 'Irrigation', 'Drain'];
}

export const answerKey = (moduleKey: string, fieldId: string) => `${moduleKey}.${fieldId}`;

/** CO-5 (§C3): a step whose answers differ from the copy the server last confirmed — still on this phone. The step is a
 *  module's key, 'findings' or 'outcome'. */
export function stepUnsent(rec: CalloutRecord, sent: CalloutRecord | null | undefined, step: string): boolean {
  const base = sent ?? emptyCalloutRecord();
  /* The same answer reads the same whatever order its parts came back in from the server. */
  const canon = (x: unknown): string => Array.isArray(x) ? `[${x.map(canon).join(',')}]`
    : x && typeof x === 'object' ? `{${Object.keys(x as object).sort().filter((k) => (x as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canon((x as Record<string, unknown>)[k])}`).join(',')}}` : JSON.stringify(x ?? null);
  if (step === 'findings') return canon(rec.findings ?? []) !== canon(base.findings ?? []);
  if (step === 'outcome') return canon(rec.outcome ?? null) !== canon(base.outcome ?? null);
  const pre = `${step}.`;
  const pick = (r: CalloutRecord) => canon(Object.keys(r.answers ?? {}).filter((k) => k.startsWith(pre)).sort().map((k) => [k, r.answers[k]]));
  return pick(rec) !== pick(base);
}

/** Stage C: an answer kept only in the shape its field takes (a check its result; a choice one of its options; …); null when
 *  it fits nothing. The server keeps only these, so "the water source" is a source, never a Pass. */
export function cleanAnswer(f: FieldDef, a: FieldAnswer, refs?: string[]): FieldAnswer | null {
  const note = typeof a.note === 'string' ? a.note.slice(0, 600) : undefined;
  const how = a.how === 'measured' || a.how === 'estimated' ? a.how : undefined;
  switch (f.kind) {
    case 'check': return a.result && CHECK_RESULTS.some((r) => r.v === a.result) ? { result: a.result, ...(note !== undefined ? { note } : {}) } : null;
    case 'choice': return typeof a.v === 'string' && f.options!.includes(a.v) ? { v: a.v } : null;
    case 'multi': { const v = Array.isArray(a.v) ? [...new Set(a.v.filter((x) => f.options!.includes(String(x))))] : []; return v.length ? { v } : null; }
    /* Stage C (CO-3 R2-1): "only if measured" hides the choice on the card; what a phone sent is kept as sent — an
       estimate is never turned into a measurement on a signed report (an older card or an older app may still send one). */
    case 'number': { const h = f.noHow ? undefined : how;
      /* CO-5: a number with a note of its own (a lab result's method and date) keeps it, with its value only. */
      const own = f.noteLabel && note?.trim() ? { note: note.trim().slice(0, 200) } : {};
      return typeof a.v === 'number' && Number.isFinite(a.v) ? { v: a.v, ...(h ? { how: h } : {}), ...own } : h ? { how: h } : null; }
    case 'dims': { const d = a.dims ?? {}; const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : null);
      const dims = { h: n(d.h), w: n(d.w), d: n(d.d) }; return dims.h !== null || dims.w !== null || dims.d !== null || how ? { dims, ...(how ? { how } : {}) } : null; }
    case 'text': return typeof a.v === 'string' && a.v.trim() ? { v: a.v.slice(0, 600) } : null;
    /* One of the things on the card (when the list is known), never free words. */
    case 'ref': return typeof a.v === 'string' && a.v.trim() && a.v.length <= 160 && (!refs || refs.includes(a.v)) ? { v: a.v } : null;
  }
}
/** The water source the technician confirmed, as the office's code (municipal, borehole, …); null when not answered. */
export function confirmedSource(rec: CalloutRecord | null | undefined): WaterSource | null {
  const label = rec?.answers?.[answerKey('site', 'source')]?.v;
  return WATER_SOURCES.find((s) => s.label === label)?.v ?? null;
}
export const fieldShown = (f: FieldDef, moduleKey: string, answers: Record<string, FieldAnswer>) => {
  /* A chips answer (several chosen) holds when any of them is one of the values. */
  const holds = (c: { field: string; is: string[] }) => { const v = answers[answerKey(moduleKey, c.field)]?.v;
    return Array.isArray(v) ? v.some((x) => c.is.includes(String(x))) : c.is.includes(String(v ?? '')); };
  return !f.showIf || (holds(f.showIf) && (!f.showIf.and || holds(f.showIf.and)));
};

const filled = (a: FieldAnswer | undefined) => !!a && (a.result !== undefined || (Array.isArray(a.v) ? a.v.length > 0
  : a.v !== undefined && a.v !== null && String(a.v).trim() !== '') || !!(a.dims && (a.dims.h || a.dims.w || a.dims.d)));

/** A Pass that needs its proof has it: a note, or one of the answers that count (§J2: only a check actually done is Pass). */
export function proofMet(f: FieldDef, moduleKey: string, answers: Record<string, FieldAnswer>): boolean {
  const a = answers[answerKey(moduleKey, f.id)];
  if (!f.proof || a?.result !== 'pass') return true;
  if (String(a.note ?? '').trim()) return true;
  return f.proof.or.some((k) => filled(answers[k.includes('.') ? k : answerKey(moduleKey, k)]));
}

/** How far a module has got: answered / shown. */
export function moduleProgress(m: { key: string; def: ModuleDef }, answers: Record<string, FieldAnswer>) {
  const shown = m.def.fields.filter((f) => fieldShown(f, m.key, answers));
  return { done: shown.filter((f) => filled(answers[answerKey(m.key, f.id)])).length, of: shown.length };
}

/** What is still to do before the customer can sign; [] when the card stands (the server asks the same at close). */
export function calloutProblems(brief: CalloutBrief | null | undefined, rec: CalloutRecord | null | undefined): string[] {
  if (!brief) return [];
  const r = rec ?? emptyCalloutRecord();
  const out: string[] = [];
  if (!filled(r.answers[answerKey('site', 'source')])) out.push('Confirm the water source');
  const mods = calloutModules(brief, calloutVersionOf(r));
  for (const m of mods) {
    for (const f of m.def.fields) {
      /* Stage C (CO-3 B2): a run's end that is no longer on the card (a count lowered) is chosen again before signing. */
      if (f.kind === 'ref' && m.system && fieldShown(f, m.key, r.answers)) {
        const v = r.answers[answerKey(m.key, f.id)]?.v;
        if (v && !calloutRefs(brief, m.system.id, r.answers).includes(String(v))) out.push(`Choose the end again: ${f.label}`);
      }
      if (f.kind !== 'check' || !fieldShown(f, m.key, r.answers)) continue;
      const a = r.answers[answerKey(m.key, f.id)];
      if (a?.result === 'issue' && !String(a.note ?? '').trim()) out.push(`Describe the issue: ${f.label}`);
      if (a?.result === 'not-tested' && !String(a.note ?? '').trim()) out.push(`Say why it was not tested: ${f.label}`);
      if (!proofMet(f, m.key, r.answers)) out.push(`${f.proof!.need}: ${f.label}`);
    }
  }
  /* A visit that could not go ahead (no access, nobody there, unsafe) records nothing on the systems — truthfully (§L9).
     Otherwise each system has at least one answer, across all of its steps. */
  const stopped = ['no-access', 'customer-away', 'unsafe'].includes(String(r.outcome?.code ?? ''));
  if (!stopped) for (const sys of brief.systems) {
    const done = mods.filter((m) => m.system?.id === sys.id).reduce((t, m) => t + moduleProgress(m, r.answers).done, 0);
    if (done === 0) out.push(`Record at least one answer: ${sys.label}`);
  }
  r.findings.forEach((f, i) => { if (!f.observation.trim()) out.push(`Describe finding ${i + 1}`); });
  /* CO-7b: a photo of a finding that needs one, or a word on why there is none. */
  r.findings.forEach((f, i) => {
    if (findingNeedsPhoto(f, calloutVersionOf(r)) && !(f.photos ?? []).length && !String(f.noPhotoWhy ?? '').trim()) out.push(`Add a photo of finding ${i + 1}, or say why there is none`);
  });
  const code = r.outcome?.code;
  const oc = CALLOUT_OUTCOMES.find((o) => o.v === code);
  if (!oc || !outcomesFor(brief.purpose, calloutVersionOf(r)).some((o) => o.v === code)) out.push('Choose the outcome');
  else if (oc.reason && !String(r.outcome?.reason ?? '').trim()) out.push(`Say why: ${oc.label}`);
  /* CO-8c (§H2): "no full-commissioning pass without documented observations". Commissioned only with every check before
     starting passed, a start-up by the manufacturer's procedure, the baseline readings and who it was handed to; a plant
     started but not commissioned, or not started, says what is still to do and who does it (a finding: the office's
     follow-up). */
  if (brief.purpose === 'commissioning' && calloutVersionOf(r) >= 7) {
    for (const m of mods.filter((x) => x.def.id === 'roc-commission')) {
      const a = (id: string) => r.answers[answerKey(m.key, id)];
      const name = m.system?.label ?? m.title;
      const started = a('startup')?.v === COMMISSION_GRADUAL;
      if (code === 'commissioned') {
        const open = m.def.fields.filter((f) => f.kind === 'check' && f.group === 'Before starting' && a(f.id)?.result !== 'pass');
        if (open.length) out.push(`Commissioned needs every check before starting passed (${name}): ${open.map((f) => f.short ?? f.label).join(', ')}`);
        if (!started) out.push(`Commissioned needs the start-up by the manufacturer’s procedure: ${name}`);
        else {
          if (!filled(a('procedure'))) out.push(`Commissioned needs the procedure followed: ${name}`);
          const missing = m.def.fields.filter((f) => COMMISSION_BASELINE.includes(f.id) && !filled(a(f.id)));
          if (missing.length) out.push(`Commissioned needs the baseline readings (${name}): ${missing.map((f) => f.short ?? f.label).join(', ')}`);
        }
        if (!filled(a('handedTo'))) out.push(`Say who it was handed over to: ${name}`);
        /* Stage C L2: the answers agree with Commissioned. */
        if (a('shown')?.v === 'Not handed over yet') out.push(`Commissioned, but not handed over yet: choose Started — not fully commissioned, or the hand-over (${name})`);
      }
      if (code === 'commission-not-started' && started) out.push(`Not started, but the start-up says it was: choose one (${name})`);
      const left = a('left')?.v;
      if (Array.isArray(left) && left.includes('None') && left.length > 1) out.push(`Left on site: None, or what was left (${name})`);
    }
    /* Round 3 (M1): Started means at least one plant started by the procedure (one may wait for the rest). */
    if (code === 'commission-partial' && commissionStarts(r, brief) === 'none') out.push('Started, but no start-up is recorded: choose how it was started, or Not started');
    /* Stage C M-A: a plant not commissioned — whatever the outcome says stopped it (not started, started only, a follow-up
       visit, a plumber, electrician or supplier) — names what is left and who does it, unless nobody could get to it. */
    if (code && code !== 'commissioned' && !stopped && !r.findings.some((f) => f.action.trim() && f.who))
      out.push('Add what is still to do as a finding, with who does it');
  }
  /* §G1: a borehole is quoted or designed only on its lab results ("Ready to quote pending lab" is Waiting for lab results). */
  /* Stage C (CO-3 S3): "Results here" stands only with the lab's reference and at least one result copied from it. */
  const labIn = (key: string) => r.answers[answerKey(key, 'lab')]?.v === 'Results here' && filled(r.answers[answerKey(key, 'labRef')])
    && Object.keys(r.answers).some((k) => k.startsWith(`${key}.r-`) && k !== `${key}.r-ecUnit` && filled(r.answers[k]));
  /* Stage C (CO-4): a plant on borehole water is quoted only on its lab results too (§G1), with the lab's reference. */
  const borehole = r.answers[answerKey('site', 'source')]?.v === 'Borehole';
  if ((code === 'ready-to-quote' || code === 'supplier-design') && borehole) {
    for (const m of mods.filter((x) => x.def.id === 'roc-survey' && !(r.answers[answerKey(x.key, 'lab')]?.v === 'Results here' && filled(r.answers[answerKey(x.key, 'labRef')])))) {
      out.push(r.answers[answerKey(m.key, 'lab')]?.v === 'Results here' ? 'Copy the lab\'s reference, or choose Waiting for lab results'
        : 'A plant on borehole water is quoted only on its lab results: choose Waiting for lab results');
    }
  }
  /* Stage C (CO-4): a dispenser taken to the workshop leaves with its condition recorded, and the visit is not "done". */
  for (const m of mods.filter((x) => x.def.id === 'disp-visit' && r.answers[answerKey(x.key, 'done')]?.v === 'Taken to the workshop')) {
    if (!filled(r.answers[answerKey(m.key, 'condition')])) out.push(`Record its condition when taken: ${m.system?.label ?? 'Dispenser'}`);
    if (code === 'done' || code === 'no-work') out.push('A dispenser taken to the workshop is not done: choose Assessed — repair or parts needed, or Follow-up visit needed');
  }
  if (code === 'ready-to-quote' || code === 'supplier-design') {
    for (const m of mods.filter((x) => x.def.id === 'bh-source' && !labIn(x.key))) {
      out.push(r.answers[answerKey(m.key, 'lab')]?.v === 'Results here'
        ? 'Copy the lab\'s reference and its results, or choose Waiting for lab results'
        : 'A borehole is quoted only on its lab results: choose Waiting for lab results');
    }
  }

  return out;
}

/** The words the customer signs, by the visit's purpose (§J3: a survey acknowledgement is not an installation acceptance). */
/** CO-8c (Stage C M-B): a commissioning's words say what happened — a start-up and its readings only when the plant was
 *  started (by the manufacturer's procedure, and not closed as Not started); otherwise that it was not. A card below v7
 *  signs a visit's words. Without the record (a screen before the card is read) the start-up's words are not claimed. */
/** Round 3 (M1): how many of the card's plants were started by the procedure — all, some or none. With the brief, each
 *  booked plant; without it, every plant answered. A card closed Not started started none. */
export function commissionStarts(rec: Pick<CalloutRecord, 'answers' | 'outcome'> | null | undefined, brief?: Pick<CalloutBrief, 'systems'> | null): 'all' | 'some' | 'none' {
  if (!rec || rec.outcome?.code === 'commission-not-started') return 'none';
  const keys = brief ? brief.systems.filter((s) => COMMISSIONING_KINDS.includes(s.kind)).map((s) => `roc-commission:${s.id}.startup`)
    : Object.keys(rec.answers ?? {}).filter((k) => k.startsWith('roc-commission:') && k.endsWith('.startup'));
  const n = keys.filter((k) => rec.answers?.[k]?.v === COMMISSION_GRADUAL).length;
  return !keys.length || n === 0 ? 'none' : n === keys.length ? 'all' : 'some';
}
export const commissionStarted = (rec: Pick<CalloutRecord, 'answers' | 'outcome'> | null | undefined, brief?: Pick<CalloutBrief, 'systems'> | null) =>
  commissionStarts(rec, brief) === 'all';
export const calloutStatement = (purpose: CalloutPurpose, rec?: Pick<CalloutRecord, 'answers' | 'outcome' | 'version'> | null,
  brief?: Pick<CalloutBrief, 'systems'> | null) => purpose === 'survey'
  ? 'I was present for this site survey. It is not an installation, and I have not accepted any work or price.'
  : purpose === 'commissioning' && calloutVersionOf(rec) >= 7
    ? ({ all: 'I was present for the start-up and was shown the readings recorded. They are what was measured on the day, not a performance guarantee.',
        some: 'I was present for the start-up of what was started and was shown its readings, as measured on the day, not a performance guarantee. The technician explained what is still needed for the rest.',
        none: 'The plant was not started. The technician explained what is still needed before it can be.' } as const)[commissionStarts(rec, brief)]
    : 'The technician explained what was found and what was not tested. Any further work needs my approval first.';

/* ── The report Ops keeps: self-describing, so it reads the same whatever the template becomes ── */
/** V10.1 CO-8 (spec §G5): a system's connections as the technician recorded them on the pipe runs — what is joined to what,
 *  how far, how high, existing or proposed. Drawn as a practical diagram (never CAD, never a treatment order the app made up). */
export interface CalloutDiagramEdge { from: string; to: string; length: number | null; rise: number | null; dir: '' | 'up' | 'down' | 'level'; proposed: boolean; route: string }
export interface CalloutDiagram { system: string; nodes: string[]; edges: CalloutDiagramEdge[] }

export interface CalloutReport {
  template: string;
  version: number;
  purpose: string;
  systems: string[];
  sections: { title: string; rows: { label: string; value: string; flag?: 'issue' | 'not-tested' | 'not-accessible' }[] }[];
  findings: { type: string; where: string; before: string; severity: string; observation: string; action: string; who: string; quote: boolean;
    photos?: FindingPhoto[]; noPhotoWhy?: string }[];
  /** CO-8: each borehole system's connection diagram (only those with a run recorded). */
  diagrams?: CalloutDiagram[];
  issues: string[];
  notTested: string[];
  outcome: { code: string; label: string; reason: string; next: string };
  statement: string;
}
const resultLabel = (r: CheckResult) => CHECK_RESULTS.find((x) => x.v === r)?.label ?? r;
function shownValue(f: FieldDef, a: FieldAnswer): string {
  if (f.kind === 'check') return [resultLabel(a.result!), String(a.note ?? '').trim()].filter(Boolean).join(' — ');
  if (f.kind === 'dims') {
    const d = a.dims ?? {};
    return `${[d.h, d.w, d.d].map((x) => (x || x === 0 ? String(x) : '?')).join(' × ')} ${f.unit ?? ''}${a.how ? ` (${a.how})` : ''}`.trim();
  }
  if (Array.isArray(a.v)) return a.v.join(', ');
  return `${String(a.v)}${f.unit ? ` ${f.unit}` : ''}${a.how && f.kind === 'number' && !f.noHow ? ` (${a.how})` : ''}${f.kind === 'number' && f.noteLabel && a.note?.trim() ? ` — ${a.note.trim()}` : ''}`;
}
/** CO-8 (§G5): the connections of each system with pipe runs, in the order recorded. */
export function calloutDiagrams(brief: CalloutBrief, rec: CalloutRecord): CalloutDiagram[] {
  return calloutModules(brief, calloutVersionOf(rec)).filter((m) => m.def.id === 'bh-pipes').flatMap((m) => {
    const get = (id: string) => rec.answers[answerKey(m.key, id)];
    const k = Math.min(Number(get('count')?.v ?? 0) || 0, BH_RUN_MAX);
    const edges: CalloutDiagramEdge[] = [];
    for (let n = 1; n <= k; n += 1) {
      const g = (id: string) => get(`r${n}-${id}`);
      const from = String(g('from')?.v ?? '').trim(), to = String(g('to')?.v ?? '').trim();
      if (!from || !to) continue;
      const dirV = String(g('dir')?.v ?? '');
      const len = g('length')?.v, h = g('height')?.v;
      edges.push({ from, to, length: typeof len === 'number' ? len : null, rise: typeof h === 'number' ? h : null,
        dir: dirV === 'Goes up' ? 'up' : dirV === 'Goes down' ? 'down' : dirV === 'Level' ? 'level' : '', proposed: g('state')?.v === 'Proposed', route: String(g('route')?.v ?? '') });
    }
    if (!edges.length) return [];
    const nodes: string[] = [];
    for (const e of edges) for (const x of [e.from, e.to]) if (!nodes.includes(x)) nodes.push(x);
    return [{ system: m.system?.label ?? m.title, nodes, edges }];
  });
}

/** CO-8: where each box goes — a column by its longest path from where the water starts (a loop is cut where it closes),
 *  rows in the order recorded. Shared by the phone's drawing (and mirrored by Ops' own). */
export function diagramLayout(d: CalloutDiagram): { col: Record<string, number>; row: Record<string, number>; cols: number; rows: number } {
  const col: Record<string, number> = Object.fromEntries(d.nodes.map((n) => [n, 0]));
  for (let pass = 0; pass < d.nodes.length; pass += 1) {
    let moved = false;
    for (const e of d.edges) if (e.from !== e.to && col[e.to]! < col[e.from]! + 1 && col[e.from]! + 1 < d.nodes.length) { col[e.to] = col[e.from]! + 1; moved = true; }
    if (!moved) break;
  }
  const row: Record<string, number> = {};
  const used: Record<number, number> = {};
  for (const n of d.nodes) { row[n] = used[col[n]!] ?? 0; used[col[n]!] = row[n]! + 1; }
  return { col, row, cols: Math.max(1, ...Object.values(col).map((c) => c + 1)), rows: Math.max(1, ...Object.values(used)) };
}
/** CO-8: an edge's words: "12 m · up 2 m · proposed". */
export const diagramEdgeWords = (e: CalloutDiagramEdge) =>
  [e.length !== null ? `${e.length} m` : '', e.dir === 'up' || e.dir === 'down' ? `${e.dir}${e.rise !== null ? ` ${e.rise} m` : ''}` : '', e.proposed ? 'proposed' : ''].filter(Boolean).join(' · ');

export function calloutReport(brief: CalloutBrief, rec: CalloutRecord): CalloutReport {
  const issues: string[] = [], notTested: string[] = [];
  const sections = calloutModules(brief, calloutVersionOf(rec)).map((m) => ({
    title: m.title,
    rows: [...(m.def.summary ? m.def.summary((id) => rec.answers[answerKey(m.key, id)]) : []),
      ...m.def.fields.filter((f) => fieldShown(f, m.key, rec.answers) && filled(rec.answers[answerKey(m.key, f.id)])).map((f) => {
      const a = rec.answers[answerKey(m.key, f.id)]!;
      const flag = a.result === 'issue' ? 'issue' as const : a.result === 'not-tested' ? 'not-tested' as const : a.result === 'not-accessible' ? 'not-accessible' as const : undefined;
      const where = m.system ? `${m.system.label}: ` : '';
      if (flag === 'issue') issues.push(`${where}${f.label}${a.note ? ` — ${a.note.trim()}` : ''}`);
      if (flag === 'not-tested' || flag === 'not-accessible') notTested.push(`${where}${f.label}${a.note ? ` — ${a.note.trim()}` : ''}`);
      return { label: f.label, value: shownValue(f, a), ...(flag ? { flag } : {}) };
    })]
  })).filter((s) => s.rows.length);
  const oc = CALLOUT_OUTCOMES.find((o) => o.v === rec.outcome?.code);
  return {
    template: rec.template, version: rec.version,
    purpose: CALLOUT_PURPOSES.find((p) => p.v === brief.purpose)?.label ?? brief.purpose,
    systems: brief.systems.map((s) => s.label),
    sections,
    findings: rec.findings.map((f) => ({ type: f.type, where: f.where.trim(), before: f.before, severity: f.severity, observation: f.observation.trim(),
      action: f.action.trim(), who: f.who, quote: f.quote,
      ...((f.photos ?? []).length ? { photos: f.photos } : {}), ...(String(f.noPhotoWhy ?? '').trim() ? { noPhotoWhy: String(f.noPhotoWhy).trim() } : {}) })),
    issues, notTested,
    ...(calloutDiagrams(brief, rec).length ? { diagrams: calloutDiagrams(brief, rec) } : {}),
    outcome: { code: rec.outcome?.code ?? '', label: oc?.label ?? '', reason: String(rec.outcome?.reason ?? '').trim(), next: String(rec.outcome?.next ?? '').trim() },
    statement: calloutStatement(brief.purpose, rec, brief)
  };
}

/**
 * CO-5 Stage C (N5): a call-out record as the server keeps it — at the version the phone has it on (a version this template
 * knows, else the current one), each answer only in its field's own shape (cleanAnswer), a pipe run's ends only among the
 * things the card could ever name, a finding's type one of the list. The server saves this (routes/driver.ts PATCH); the
 * phone compares with it (stepUnsent), so an answer the server tidies (a note's spaces) never reads "not sent".
 */
export function cleanCalloutRecord(brief: CalloutBrief, record: CalloutRecord): CalloutRecord {
  const version = calloutVersionOf(record);
  const fields = new Map(calloutModules(brief, version).flatMap((m) => m.def.fields.map((f) => [answerKey(m.key, f.id), { f, sys: m.system?.id }] as const)));
  const refs = new Map(brief.systems.map((s) => [s.id, calloutRefs(brief, s.id, {}, { all: true })] as const));
  return {
    template: CALLOUT_TEMPLATE, version,
    answers: Object.fromEntries(Object.entries(record.answers ?? {}).flatMap(([k, a]) => {
      const hit = fields.get(k);
      const clean = hit ? cleanAnswer(hit.f, a as FieldAnswer, hit.f.kind === 'ref' ? (hit.sys ? refs.get(hit.sys) : []) : undefined) : null;
      return clean ? [[k, clean]] : [];
    })),
    findings: (record.findings ?? []).map((f) => {
      const { photos, noPhotoWhy, ...rest } = f;
      const kept = version >= 6 ? (photos ?? []).filter((p) => p && typeof p.id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(p.id))
        .map((p) => ({ id: p.id, label: (PHOTO_LABELS.some(([k]) => k === p.label) ? p.label : '') as FindingPhoto['label'], takenAt: String(p.takenAt ?? '') })).slice(0, 10) : [];
      return { ...rest, type: (FINDING_TYPES as readonly string[]).includes(f.type) ? f.type as Finding['type'] : 'Other',
        ...(kept.length ? { photos: kept } : {}), ...(version >= 6 && String(noPhotoWhy ?? '').trim() ? { noPhotoWhy: String(noPhotoWhy).trim().slice(0, 200) } : {}) };
    }),
    ...(record.outcome ? { outcome: { code: record.outcome.code as OutcomeCode | '', reason: record.outcome.reason, next: record.outcome.next } } : {})
  };
}
