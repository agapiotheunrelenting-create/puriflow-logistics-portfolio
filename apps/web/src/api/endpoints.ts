import type { Layout as SvLayout, Mark as SvMark } from '../siteVision/render';
import type {
  Area,
  PhotoLabel,
  ContentLabels,
  Customer,
  DashboardMetrics,
  Delivery,
  DispenserAnswer,
  DriverCustomer,
  HistoryEntry,
  JobCard,
  JobCardMaterial,
  NotDeliveredReason,
  Order,
  Role,
  TechnicianCategory
, CalloutRecord} from '@puriflow/shared';
import { apiFetch } from './client';
import { deviceId, deviceWords } from '../state/device';

export interface SignedIn {
  accessToken: string;
  refreshToken: string;
  driver: { id: string; name: string; role: Role };
  requiresVehicleVerification: boolean;
  /** The password was set by someone else (the seed, Render, a manager's reset): choose one first. */
  mustChangePassword?: boolean;
  /** v136: what this login still has to do before using the app. */
  firstUse?: FirstUse;
  step?: undefined;
}
/** 25 October: a management login confirms with a passkey after its password, or the authorisation code on a device
    with no passkey for it; the token stands for the sign-in until then. */
export interface SignInStep { kind: 'passkey' | 'code'; token: string; name: string }
export type LoginResponse = SignedIn | { step: SignInStep };
export const loginPasskeyOptions = (token: string) =>
  apiFetch<{ options: Record<string, any> }>('/auth/login/passkey/options', { method: 'POST', body: JSON.stringify({ token }) });
export const loginPasskey = (token: string, response: unknown) =>
  apiFetch<SignedIn>('/auth/login/passkey', { method: 'POST', body: JSON.stringify({ token, response }) });
export const loginWithCode = (token: string, code: string) =>
  apiFetch<SignedIn>('/auth/login/code', { method: 'POST', body: JSON.stringify({ token, code }) });
/** 25 October: the vehicles a driver taps at sign-in (the truck and the bakkie). */
export const listVehicles = () => apiFetch<{ vehicles: { registration: string; description: string }[] }>('/auth/vehicles');
export interface FirstUse { undertaking: string | null; email: boolean; emailRequired: boolean }

export function login(loginCode: string, password: string) {
  return apiFetch<LoginResponse>('/auth/login', {
    method: 'POST',
    /* 25 October: this phone's own id and name — one phone per driver's or technician's login. */
    body: JSON.stringify({ loginCode, password, deviceId: deviceId(), deviceName: deviceWords() })
  });
}

/* v219.8 (P1-8): extra time, asked from the sign-in screen (with the proof the refusal handed back) and answered by
   Management in Puriflow Ops. */
export interface ExtraTimeAsk { id: string; status: string; minutes: number; grantedMinutes: number | null; until: string | null; answeredBy: string | null; note: string | null; answerWithinMinutes: number }
export function askExtraTime(proof: string, minutes: number, reason: string) {
  return apiFetch<{ id: string; token: string; again: boolean }>('/auth/extra-time', { method: 'POST', body: JSON.stringify({ proof, minutes, reason }) });
}
export function askExtraTimeInApp(minutes: number, reason: string) {
  return apiFetch<{ id: string; token: string; again: boolean }>('/extra-time', { method: 'POST', body: JSON.stringify({ minutes, reason }) });
}
export function extraTimeState() {
  return apiFetch<{ closesInMinutes: number; askBeforeMinutes: number; until: string | null }>('/extra-time');
}
export function extraTimeStatus(id: string, token: string) {
  return apiFetch<{ ask: ExtraTimeAsk }>(`/auth/extra-time/${encodeURIComponent(id)}?token=${encodeURIComponent(token)}`);
}

export function verifyVehicle(registration: string) {
  return apiFetch<{ accessToken: string; registration?: string }>('/auth/verify-vehicle', {
    method: 'POST',
    body: JSON.stringify({ registration })
  });
}

export function logout(refreshToken: string) {
  return apiFetch<void>('/auth/logout', { method: 'POST', body: JSON.stringify({ refreshToken }) });
}

/** The worker's own password. This device stays signed in; every other one is signed out. */
/* v92: keep the password one was given, at the first sign-in. */
export function keepGivenPassword(current: string) {
  return apiFetch<{ status: 'kept' | 'own' }>('/auth/password/keep', {
    method: 'POST',
    body: JSON.stringify({ current })
  });
}

export function changeOwnPassword(current: string, next: string) {
  return apiFetch<{ status: 'changed'; changedAt: string }>('/auth/password', {
    method: 'POST',
    body: JSON.stringify({ current, next })
  });
}

export interface RoundStop {
  order: Order;
  customer: DriverCustomer;
}
export interface RoundArea {
  name: string;
  routeSeq: number;
  stops: RoundStop[];
}

export function getRound() {
  return apiFetch<{ areas: RoundArea[] }>('/me/round');
}

export function getOrdersByKind(kind: 'refill' | 'other', category?: string) {
  /* Narrowed server-side: Branded water supply and Product orders are
     separate sections on the driver's device, so each pulls only its own
     work rather than the whole book filtered in the browser. */
  const q = category ? `?kind=${kind}&category=${encodeURIComponent(category)}` : `?kind=${kind}`;
  return apiFetch<{ orders: { order: Order; customer: DriverCustomer | null }[] }>(`/me/orders${q}`);
}

/** Technician's order feed, scoped server-side to one category at a time (Filter Service or
 * Installations are kept in separate menu sections, never merged into one list). */
export function getTechnicianOrders(category: TechnicianCategory) {
  return apiFetch<{ orders: { order: Order; customer: DriverCustomer | null }[] }>(`/me/technician-orders?category=${category}`);
}

export interface TechnicianSectionSummary {
  waiting: number;
  inProgress: number;
  completed: number;
}

export interface TechnicianSummary {
  filterService: TechnicianSectionSummary;
  installation: TechnicianSectionSummary;
  /* PH-MENUS: absent from an older server (read as none). */
  callout?: TechnicianSectionSummary;
  dispenser?: TechnicianSectionSummary;
}

export function getTechnicianSummary() {
  return apiFetch<TechnicianSummary>('/me/technician-summary');
}

/* v113 (DRV-03, WT-15): the bottom navigation's counts in one call. */
export type NavCounts =
  | { role: 'driver'; run: { total: number; done: number }; refill: number; branded: number; products: number; at: string }
  | { role: 'technician'; filterService: number; installations: number; callouts?: number; dispensers?: number; at: string };
export function getNavCounts() {
  return apiFetch<NavCounts>('/me/nav-counts');
}

export interface Exposure {
  owing: number;
  owed: number;
  square: number;
  netOut: number;
}

export function getMyExposure() {
  return apiFetch<Exposure>('/me/exposure');
}

/** v143: my licence and PrDP expiry, as the office keeps them. */
export interface MyExpiry { licence: string | null; prdp: string | null }
export function getMyExpiry() {
  return apiFetch<MyExpiry>('/me/expiry');
}

export interface CustomerSearchResult {
  id: string;
  name: string;
  address: string;
  area: string;
  rentalOrderId: string | null;
}

export function searchCustomers(q: string) {
  return apiFetch<{ results: CustomerSearchResult[] }>(`/me/customers/search?q=${encodeURIComponent(q)}`);
}

/** Whether the note can be emailed, and the customer's email on file
    as this person may see it ("th••••@gmail.com" for field staff). */
export interface EmailTarget {
  ready: boolean;
  onFile: boolean;
  shown: string | null;
  /** v134: the office has the note go by itself: on its way now, or that failed. */
  auto?: 'sending' | 'failed';
}
/** Where to send it: an address typed at the door, or the one on file. */
export type EmailTo = { address: string } | { toCustomer: true };

export function getOrderDetail(orderId: string) {
  return apiFetch<{ order: Order; customer: Customer | DriverCustomer; delivery: Delivery | null; emailTo?: EmailTarget }>(`/orders/${orderId}`);
}

export function getCustomer(id: string) {
  return apiFetch<{ customer: Customer | DriverCustomer }>(`/customers/${id}`);
}

export function getCustomerHistory(id: string) {
  return apiFetch<{ history: HistoryEntry[] }>(`/customers/${id}/history`);
}

export interface CompletionPayload {
  items: { itemId?: string; productName: string; qtyDelivered: number }[];
  bottlesDelivered: number;
  bottlesCollected: number;
  signeeName: string;
  customerSignature: string;
  driverSignature: string;
  photo?: string | null;
  notes?: string;
  position?: { lat: number; lng: number; accuracyM?: number | null } | null;
  /** On an exchange marked for the free dispenser service: was it done? */
  dispenserServiced?: boolean;
  /** Ops v148: on a rental stop, a faulty dispenser collected for the workshop. */
  faultyDispenser?: { fault: string; swapped: boolean };
  /** Money taken at the door, if any. */
  payment?: { amount: number; method: PaymentMethod; reference?: string; receipt?: string; receiptEmailed?: boolean } | null;
}
export type PaymentMethod = 'Cash' | 'Card' | 'EFT';
export const PAYMENT_METHODS: PaymentMethod[] = ['Cash', 'Card', 'EFT'];

export function completeOrder(orderId: string, payload: CompletionPayload) {
  return apiFetch<{ delivery: Delivery; alreadyCompleted: boolean }>(`/orders/${orderId}/complete`, {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

/* v96: the driver could not deliver it, and why. Back to the office. */
export interface NotDeliveredPayload {
  reason: NotDeliveredReason;
  note?: string;
}
export function reportNotDelivered(orderId: string, payload: NotDeliveredPayload) {
  return apiFetch<{ order: Order; repeat: boolean }>(`/orders/${orderId}/not-delivered`, {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

/* v105: at the gate with no answer, ask the office to phone the customer. */
export function askOfficeToCall(orderId: string, note?: string) {
  return apiFetch<{ asked: boolean; repeat: boolean; at: string }>(`/orders/${orderId}/call-customer`, {
    method: 'POST',
    body: JSON.stringify(note ? { note } : {})
  });
}

export function setDuty(on: boolean) {
  return apiFetch<void>('/duty', { method: 'POST', body: JSON.stringify({ on }) });
}

/* ── The van's bottles and the day's summary ─────────────────────── */
export interface VanLine { container: string; water: string; full: number; empty?: number }
export function sendVanCount(kind: 'van-load' | 'van-return', branch: string, lines: VanLine[]) {
  return apiFetch<{ id: string; reported: boolean }>('/me/van-count', { method: 'POST', body: JSON.stringify({ kind, branch, lines }) });
}
export interface VanCountSent { at: string; branch: string; full: number; empty: number; lines: number; reported: boolean }
export interface DaySummary { day: string; stops: number; bottlesOut: number; bottlesBack: number; cash: number; card: number; sent?: { load: VanCountSent | null; back: VanCountSent | null; daySentAt: string | null } }
export function getDaySummary() {
  return apiFetch<{ summary: DaySummary }>('/me/day-summary');
}
export function endOfDay(notes?: string) {
  return apiFetch<{ summary: DaySummary; sent: boolean }>('/me/end-of-day', { method: 'POST', body: JSON.stringify({ notes }) });
}

/* ── Notifications on this phone ─────────────────────────────────── */
export function getPushKey() {
  return apiFetch<{ publicKey: string; phones: number }>('/push/key');
}
export function savePushSubscription(sub: { endpoint: string; keys: { p256dh: string; auth: string } }) {
  return apiFetch<void>('/me/push-subscription', { method: 'POST', body: JSON.stringify(sub) });
}
export function deletePushSubscription(endpoint: string) {
  return apiFetch<void>('/me/push-subscription', { method: 'DELETE', body: JSON.stringify({ endpoint }) });
}

/* keepalive: a send made as the app goes to the background is allowed
   to finish after the page is hidden. */
/** V10.1 A1: one position, with the time the phone took it and its own id (a fix sent twice is written once). */
export interface PositionFix { lat: number; lng: number; accuracyM: number | null; at: string; fixId: string; vehicle?: string | null }
export function sendPosition(fix: PositionFix) {
  return apiFetch<void>('/positions', { method: 'POST', body: JSON.stringify(fix), keepalive: true });
}
/** V10.1 A1: the positions kept while there was no signal, oldest first (up to 500). */
export function sendPositions(fixes: PositionFix[]) {
  /* sentAt: the phone's clock now, so the server can correct the times of a phone whose clock is wrong (Stage C M4);
     30 s for an answer (a dead link must not hold the queue, L1). */
  return apiFetch<{ received: number; written: number; alreadyHad: number; leftOut: number }>('/positions/batch',
    { method: 'POST', body: JSON.stringify({ fixes, sentAt: new Date().toISOString() }), timeoutMs: 30_000 });
}

/** Management: one customer's orders as the office sent them — open, and completed this delivery month. */
export function getCustomerOrders(id: string) {
  return apiFetch<{ orders: Order[] }>(`/customers/${id}/orders`);
}

export function listCustomers() {
  return apiFetch<{ customers: Customer[] }>('/customers');
}

export interface CustomerPatch {
  name?: string;
  address?: string;
  area?: string;
  phone?: string | null;
  email?: string | null;
  monthlyQuota?: number;
  waterType?: 'mineralised' | 'alkaline';
  deliveryNotes?: string;
}

export function patchCustomer(id: string, patch: CustomerPatch) {
  return apiFetch<{ customer: Customer }>(`/customers/${id}`, { method: 'PATCH', body: JSON.stringify(patch) });
}

export function getAreas() {
  return apiFetch<{ areas: Area[] }>('/areas');
}

export function getRoundProgress() {
  return apiFetch<{ total: number; done: number }>('/round-progress');
}

export function getDashboardMetrics() {
  return apiFetch<DashboardMetrics>('/metrics/dashboard');
}

export interface LiveFleetEntry {
  driverId: string;
  driverName: string;
  vehicleRegistration: string | null;
  onDuty: boolean;
  lat: number | null;
  lng: number | null;
  accuracyM: number | null;
  recordedAt: string | null;
  /** When the driver went on duty. */
  dutySince?: string | null;
}

export function getLiveFleet() {
  return apiFetch<{ fleet: LiveFleetEntry[] }>('/drivers/positions/live');
}

/* ── The office link, for the management login ───────────────────── */
export interface OfficeLinkStatus {
  configured: boolean;
  host: string | null;
  attempts: { reference: string; at: string; ok: boolean; status: number | null; error: string | null }[];
  events: { kind: string; at: string; deliveredAt: string | null; attempts: number; error: string | null }[];
}
export function getOfficeLinkStatus() {
  return apiFetch<OfficeLinkStatus>('/office-link/status');
}
export interface OfficeLinkCheck { configured: boolean; host: string | null; ok: boolean; status: number; ms: number; verdict: string; message: string }
export function checkOfficeLink() {
  return apiFetch<OfficeLinkCheck>('/office-link/check', { method: 'POST' });
}

export function getContentLabels() {
  return apiFetch<{ labels: ContentLabels }>('/content-labels');
}

export function putContentLabels(labels: ContentLabels) {
  return apiFetch<{ labels: ContentLabels }>('/content-labels', { method: 'PUT', body: JSON.stringify(labels) });
}

export function resetContentLabels() {
  return apiFetch<void>('/content-labels/reset', { method: 'POST' });
}

export function sendDeliveryEmail(deliveryId: string, to: EmailTo) {
  return apiFetch<{ status: string; sentTo?: string | null }>(`/deliveries/${deliveryId}/email`, {
    method: 'POST',
    body: JSON.stringify(to)
  });
}

export interface VehicleOption {
  registration: string;
  description: string;
  active: boolean;
}

export function getVehicles() {
  return apiFetch<{ vehicles: VehicleOption[] }>('/vehicles');
}

/** SiteVision Phase 4: the approved plan behind an installation (its lines, the layout drawn at the evaluation). */
export interface JobPlanLine { key: string; action: string; name: string; qty: number; unit: string | null; pipeSize: string | null; pipeType: string | null; fittings: string | null; note: string | null }
export interface JobPlan { survey: { ref: string; version: number }; lines: JobPlanLine[]; layout: SvLayout | null; hardness: number | null }
export function getJobPlan(orderId: string) {
  return apiFetch<{ plan: JobPlan | null }>(`/jobcards/${orderId}/plan`);
}

/* CO-5 Stage C round 3: a job card's call gives up after a while (no signal that never answers, a captive Wi-Fi page) so
   the phone keeps the work and moves on, rather than wait for ever — a close carries two signatures, so it waits longer.
   Each attempt its own wait (apiFetch's timeoutMs). */
const JOB_CARD_WAIT = 30_000, CLOSE_WAIT = 90_000;

export function getJobCard(orderId: string) {
  return apiFetch<{ jobCard: JobCard }>(`/jobcards/${orderId}`, { timeoutMs: JOB_CARD_WAIT });
}

/** G1 (16 November): what this phone holds for someone else, told to the office (the Service Book row, Notifications). */
export interface KeptItem {
  orderId: string;
  keptForId: string | null;
  what: 'job-card' | 'delivery';
  steps: ('checked-in' | 'saved' | 'checked-out' | 'completed' | 'delivered' | 'not-delivered')[];
  queuedAt: string | null;
}
export function reportKeptOnPhone(items: KeptItem[]) {
  /* Round 4 (B): it gives up too, so a sending run never waits on it for ever. */
  return apiFetch<{ results: { orderId: string; told: boolean; keptFor?: string }[] }>('/me/kept-on-phone', { method: 'POST', body: JSON.stringify({ items }), timeoutMs: JOB_CARD_WAIT });
}

export function checkInJobCard(orderId: string, clientTimestamp?: string) {
  return apiFetch<{ jobCard: JobCard }>(`/jobcards/${orderId}/check-in`, { method: 'POST', body: JSON.stringify({ clientTimestamp }), timeoutMs: JOB_CARD_WAIT });
}

export function checkOutJobCard(orderId: string, clientTimestamp?: string) {
  return apiFetch<{ jobCard: JobCard }>(`/jobcards/${orderId}/check-out`, { method: 'POST', body: JSON.stringify({ clientTimestamp }), timeoutMs: JOB_CARD_WAIT });
}

export interface JobCardPatch {
  vehicleRegistration?: string | null;
  jobNotes?: string;
  materials?: JobCardMaterial[];
  /** Order item ids ticked on the parts list. */
  partsDone?: string[];
  /** v105: Save progress pressed — the office is told (a tick on its own is not). */
  announce?: boolean;
  /** v219.8 (SB218-O5): a dispenser service's checks as answered. */
  dispenserAnswers?: DispenserAnswer[];
  /** V10.1 CO-1: a call-out's answers, findings and outcome. */
  calloutRecord?: CalloutRecord;
}

export function patchJobCard(orderId: string, patch: JobCardPatch) {
  return apiFetch<{ jobCard: JobCard }>(`/jobcards/${orderId}`, { method: 'PATCH', body: JSON.stringify(patch), timeoutMs: JOB_CARD_WAIT });
}

export interface CloseJobCardPayload {
  signeeName: string;
  customerSignature: string;
  technicianSignature: string;
  /** v219.8: a dispenser service with a Fail — the customer was told. */
  toldOfFail?: boolean;
}

export function closeJobCard(orderId: string, payload: CloseJobCardPayload) {
  return apiFetch<{ jobCard: JobCard; alreadyClosed: boolean }>(`/jobcards/${orderId}/close`, {
    method: 'POST',
    body: JSON.stringify(payload),
    timeoutMs: CLOSE_WAIT
  });
}

export function emailJobCardProgress(orderId: string, to: EmailTo) {
  return apiFetch<{ status: string; sentTo?: string | null }>(`/jobcards/${orderId}/email-progress`, {
    method: 'POST',
    body: JSON.stringify(to)
  });
}

/* ── Settings → Passwords (management) ────────────────────────────── */
export interface WorkerPassword {
  id: string;
  name: string;
  loginCode: string;
  role: string;
  active: boolean;
  /** A constant mask. The real password is not stored in a readable form. */
  masked: string;
  passwordChangedAt: string | null;
  setBy: string | null;
  /** They chose it themselves; until they do, they are asked at their next sign-in. */
  choseOwn?: boolean;
  /** v92: when they kept the one they were given instead. */
  keptAt?: string | null;
  /** v132: phones with notifications on for this login. */
  phones?: number;
  /** v113 (CHAT-01): their home branch, for the team chat. */
  branch?: string | null;
  /** v140: the owner's login. */
  isOwner?: boolean;
  /** 25 October: the phone that holds the login (drivers and technicians), released here. */
  device?: { name: string; since: string } | null;
  /** V91-DEV1: every device the login is used on — approved, or waiting for Management's yes. */
  devices?: LoginDeviceRow[];
}
export interface LoginDeviceRow { id: string; name: string; since: string; lastSeen: string; approved: boolean; approvedAt: string | null; approvedBy: string | null }
export const approveLoginDevice = (id: string, device: string, secondaryPassword: string) =>
  apiFetch<{ ok: boolean; name: string; device: { id: string; name: string } }>(`/logins/${encodeURIComponent(id)}/devices/${encodeURIComponent(device)}/approve`, { method: 'POST', body: JSON.stringify({ secondaryPassword }) });
export const removeLoginDevice = (id: string, device: string, secondaryPassword: string) =>
  apiFetch<{ ok: boolean; name: string; device: { id: string; name: string } }>(`/logins/${encodeURIComponent(id)}/devices/${encodeURIComponent(device)}/remove`, { method: 'POST', body: JSON.stringify({ secondaryPassword }) });
export const releaseDevice = (id: string, secondaryPassword: string) =>
  apiFetch<{ released: boolean; name: string }>(`/logins/${encodeURIComponent(id)}/device/release`, { method: 'POST', body: JSON.stringify({ secondaryPassword }) });
/** v140: whether the owner's login is marked, and whether it is this one. Once marked, only the owner changes Team logins. */
export interface TeamOwner { marked: boolean; isMe: boolean }

export function getWorkerPasswords() {
  return apiFetch<{ workers: WorkerPassword[]; canReveal: boolean; note: string; branches?: string[]; owner?: TeamOwner }>('/passwords');
}

/* ── v140: the owner's Team logins ─────────────────────────────────── */
/** Marks this login as the owner's, once, with the authorisation code. */
export const claimOwner = (secondaryPassword: string) =>
  apiFetch<{ owner: TeamOwner }>('/owner/claim', { method: 'POST', body: JSON.stringify({ secondaryPassword }) });
/** What deleting a switched-off login would remove, without removing it. */
export const eraseLoginCheck = (id: string, secondaryPassword: string) =>
  apiFetch<{ name: string; erased: Record<string, number> }>(`/logins/${id}/erase/check`, { method: 'POST', body: JSON.stringify({ secondaryPassword }) });
export const eraseLogin = (id: string, secondaryPassword: string) =>
  apiFetch<{ name: string; erased: Record<string, number> }>(`/logins/${id}/erase`, { method: 'POST', body: JSON.stringify({ secondaryPassword }) });

export function unlockPasswords(secondaryPassword: string) {
  return apiFetch<{ unlocked: boolean }>('/passwords/unlock', {
    method: 'POST',
    body: JSON.stringify({ secondaryPassword })
  });
}

/** The response carries the new password. It is the only time it exists. */
export function resetWorkerPassword(id: string, secondaryPassword: string) {
  return apiFetch<{ status: string; name: string; loginCode: string; password: string; warning: string }>(
    `/passwords/${id}/reset`,
    { method: 'POST', body: JSON.stringify({ secondaryPassword }) }
  );
}

/* ── Settings → Team logins (v99): add, rename, switch off ─────────── */
export type TeamRole = 'driver' | 'technician' | 'management' | 'coordinator' | 'workshop';
/** A new login: the password is in this response only, shown once. */
export function addTeamLogin(body: { secondaryPassword: string; name: string; role: TeamRole; loginCode: string }) {
  return apiFetch<{ id: string; name: string; loginCode: string; role: TeamRole; password: string; warning: string }>(
    '/logins', { method: 'POST', body: JSON.stringify(body) });
}
export function editTeamLogin(id: string, body: { secondaryPassword: string; name?: string; loginCode?: string; active?: boolean; branch?: string | null }) {
  return apiFetch<{ id: string; name: string; loginCode: string; role: TeamRole; active: boolean; branch?: string | null; changed: boolean }>(
    `/logins/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
}

/* ── Tutorials & training (v97) ─────────────────────────────────────── */
export interface TrainingProgressRow {
  topic: string;
  status: 'not_started' | 'started' | 'in_progress' | 'completed' | 'skipped' | 'revisited';
  step: number;
  steps: number;
  score: number | null;
  updatedAt: string;
  completedAt: string | null;
}
export interface TrainingQuestion { q: string; options: string[]; answer: number; why: string }

export function getTrainingProgress() {
  return apiFetch<{ progress: TrainingProgressRow[] }>('/training/progress');
}
export function saveTrainingProgress(topic: string, body: { status: TrainingProgressRow['status']; step: number; steps: number; score?: number | null }) {
  return apiFetch<{ progress: TrainingProgressRow }>(`/training/progress/${encodeURIComponent(topic)}`, { method: 'PUT', body: JSON.stringify(body) });
}
export function getTrainingTeam() {
  return apiFetch<{ team: { id: string; name: string; role: Role; progress: TrainingProgressRow[] }[] }>('/training/team');
}
export function getTrainingQuizzes() {
  return apiFetch<{ quizzes: Record<string, TrainingQuestion[]> }>('/training/quizzes');
}
export function saveTrainingQuiz(tutorial: string, questions: TrainingQuestion[]) {
  return apiFetch<{ ok: true }>(`/training/quizzes/${encodeURIComponent(tutorial)}`, { method: 'PUT', body: JSON.stringify({ questions }) });
}
export function resetTrainingQuiz(tutorial: string) {
  return apiFetch<{ ok: true }>(`/training/quizzes/${encodeURIComponent(tutorial)}`, { method: 'DELETE' });
}

/* ── Team chat (Ops v99, §17): "Drivers & technicians", with the office ── */
export interface TeamMessage {
  id: number;
  at: string;
  author: { id: string; name: string; branch: string | null; app: 'office' | 'driver-app'; role: string | null };
  mine: boolean;
  body: string;
  removed: boolean;
  orderRef: string | null;
  /* Ops v138: reactions, in the quick set's order. */
  reactions?: TeamReaction[];
}
export const TEAM_REACTIONS = ['👍', '✅', '❤️', '😂', '😮', '😢', '🙏'] as const;
export interface TeamReaction { emoji: (typeof TEAM_REACTIONS)[number]; count: number; names: string[]; mine: boolean }
/* v113 (CHAT-01): a conversation — 'field' (All) or 'field:<branch>'. */
export interface TeamChannel { id: string; name: string; unread: number }
export function getTeamChat(q: { after?: number; before?: number; channel?: string; rx?: string | null } = {}) {
  const p = new URLSearchParams();
  if (q.after !== undefined) p.set('after', String(q.after));
  if (q.before !== undefined) p.set('before', String(q.before));
  if (q.channel) p.set('channel', q.channel);
  if (q.rx) p.set('rx', q.rx);
  return apiFetch<{ messages: TeamMessage[]; more: boolean; unread: number; channels?: TeamChannel[]; channel?: string;
    reactions?: { id: number; channel: string; reactions: TeamReaction[] }[]; rxAt?: string }>(`/team-chat${p.toString() ? `?${p}` : ''}`);
}
export function reactTeamChat(id: number, emoji: TeamReaction['emoji'] | null, channel?: string) {
  return apiFetch<{ id: number; reactions: TeamReaction[] }>(`/team-chat/${id}/react`, { method: 'POST', body: JSON.stringify({ emoji, ...(channel ? { channel } : {}) }) });
}
export function getTeamChatUnread() {
  return apiFetch<{ unread: number; offline?: boolean }>('/team-chat/unread');
}
export function sendTeamChat(body: string, orderRef?: string | null, channel?: string) {
  return apiFetch<{ message: TeamMessage }>('/team-chat', { method: 'POST', body: JSON.stringify({ body, orderRef: orderRef || null, ...(channel ? { channel } : {}) }) });
}
export function readTeamChat(upTo: number, channel?: string) {
  return apiFetch<{ unread: number; byChannel?: Record<string, number> }>('/team-chat/read', { method: 'POST', body: JSON.stringify({ upTo, ...(channel ? { channel } : {}) }) });
}

/* ── v105: the Warehouse count, by the Warehouse Coordinator ─────────── */
export interface WarehouseItem {
  id: string; sku: string; name: string; section: string; group: string; unit: string;
  /** Units in a bale (a pack), when it is counted in bales and loose. */
  packQty: number | null; packName: string | null;
  /** The Warehouse held it at the last count or it moved there lately: listed first. */
  usual: boolean;
}
export interface WarehouseMonth {
  month: string; words: string; status: 'open' | 'submitted' | 'finished' | 'none'; sentBy: string | null; sentAt: string | null;
  /** Ops v215: the count a recount is sent against, and how many sends from the phone it holds. */
  countId?: string | null;
  sends?: number;
}
export interface WarehouseItems { place: string; months: WarehouseMonth[]; suggested: string; items: WarehouseItem[] }
export interface WarehouseCountLine { itemId: string; qty: number }
/** Ops v215: the office's answer to a send — what it now holds for the count. Never a figure the book expects. */
export interface WarehouseReceipt {
  recorded: boolean; repeat?: boolean; countId?: string; month: string; monthWords?: string; status?: string;
  /** This send (or, asked again, the last one): Count 1, Recount 2…; on the count, or kept beside it. */
  submission?: { seq: number; kind: 'count' | 'recount'; at: string; items: number; skipped: number; onCount: boolean } | null;
  /** The lines the count holds, from how many sends. */
  holds?: { lines: number; submissions: number };
  /** Items far from the book: count them again. Which items only. */
  flagged?: { itemId: string; sku: string; name: string }[];
  items: number; skipped?: number;
}
export function getWarehouseItems() {
  return apiFetch<WarehouseItems>('/warehouse/items');
}
export function sendWarehouseCount(body: { id: string; month: string; lines: WarehouseCountLine[]; kind?: 'count' | 'recount'; countId?: string }) {
  return apiFetch<WarehouseReceipt>('/warehouse/count', {
    method: 'POST',
    body: JSON.stringify(body)
  });
}
export function getWarehouseStatus(month: string) {
  return apiFetch<WarehouseReceipt>(`/warehouse/status?month=${encodeURIComponent(month)}`);
}

/* ── Ops v148: the Workshop's repairs, kept in Puriflow Ops ─────────── */
export type RepairOutcome = 'to_stock' | 'to_customer' | 'written_off';
export interface Repair {
  id: string; ref: string; branch: string; customer: string; address: string | null; item: string;
  faultReported: string; swapped: boolean; orderRef: string | null; bookedBy: string; bookedAt: string;
  status: 'waiting' | 'in_repair' | 'done'; startedBy: string | null; startedAt: string | null;
  faultFound: string | null; workDone: string | null; hours: number | null;
  parts: { itemId: string; name: string; qty: number }[]; partsFrom: string | null; partsRef: string | null;
  outcome: RepairOutcome | null; outcomeWords: string | null; doneBy: string | null; doneAt: string | null;
}
export interface RepairPart { id: string; sku: string | null; name: string; unit: string | null }
export interface RepairDone {
  faultFound: string; workDone: string; hours: number; outcome: RepairOutcome;
  partsFrom?: string; parts: { itemId: string; qty: number }[];
}
export function getRepairs(show: 'open' | 'done') {
  return apiFetch<{ repairs: Repair[] }>(`/workshop/repairs?show=${show}`);
}
export function getRepairParts() {
  return apiFetch<{ places: string[]; items: RepairPart[] }>('/workshop/parts');
}
export function startRepair(id: string) {
  return apiFetch<{ repair: Repair }>(`/workshop/repairs/${id}/start`, { method: 'POST', body: '{}' });
}
export function finishRepair(id: string, body: RepairDone) {
  return apiFetch<{ repair: Repair }>(`/workshop/repairs/${id}/done`, { method: 'POST', body: JSON.stringify(body) });
}

/* v113 (DRV-11): the field team's work and sign-ins, for management. */
export interface HistoryPerson { id: string; name: string; role: string }
export type HistoryWork =
  | { kind: 'delivery'; at: string; personId: string; reference: string; typeLabel: string; customer: string; area: string;
      delivered: number; collected: number; lines: number; vehicle: string | null }
  | { kind: 'job-card'; at: string; personId: string; reference: string; typeLabel: string; customer: string; area: string;
      jobCardNo: string; checkIn: string | null; checkOut: string | null; hours: number | null };
export interface HistorySignIn { kind: 'signed-in' | 'refused' | 'view-opened'; at: string; personId: string; byName?: string }
export interface TeamHistory { from: string; to: string; people: HistoryPerson[]; work: HistoryWork[]; signins: HistorySignIn[] }
export function getTeamHistory(from: string, to: string, person?: string) {
  const q = new URLSearchParams({ from, to, ...(person ? { person } : {}) });
  return apiFetch<TeamHistory>(`/mgmt/history?${q.toString()}`);
}

/* v114: fuel consumption — each fill-up, into the office's Expenses. */
export interface FuelEntry {
  id: string; branch: string; vehicle: string; filledOn: string; litres: number; amount: number; odometer: number; station: string;
  hadSlip: boolean; sentAt: string | null; opsRef: string | null; lastError: string | null; createdAt: string;
  /** v136: what the fill-up says — R a litre, and since this van's last fill the km, km a litre and R a km. */
  figures?: { perLitre: number; km: number | null; kmPerLitre: number | null; randPerKm: number | null };
}
export interface FuelVehicle { registration: string; description: string; lastOdometer: number | null; lastOn: string | null;
  /** v115: its last twelve fill-ups, oldest first, for the slip checks (older servers send none). */
  fills?: { spentOn: string; createdAt: string; odometer: number; amount: number }[] }
export interface FuelBook { entries: FuelEntry[]; branch: string | null; branches: string[]; vehicle: string | null; vehicles: FuelVehicle[];
  /** Ops release 3: the fuel check's distance, as the office sets it (2,000 km when the office could not be read). */
  kmJump?: number }
export function getFuel() {
  return apiFetch<FuelBook>('/fuel');
}
export function sendFuelEntry(body: { id: string; branch: string; vehicle: string; filledOn: string; litres: number; amount: number; odometer: number; station?: string; slip?: string | null }) {
  return apiFetch<{ entry: FuelEntry }>('/fuel', { method: 'POST', body: JSON.stringify(body) });
}

/* ── v136: before first use, a forgotten password, a manager's passkeys ───────────────────────── */
export interface Undertaking { version: string; title: string; intro: string; points: string[]; confirm: string; signedAt: string | null; needed: boolean }
export const getUndertaking = () => apiFetch<Undertaking>('/undertaking');
export const signUndertaking = (body: { version: string; fullName: string; signature: string; agreed: true }) =>
  apiFetch<{ signedAt: string | null; version: string }>('/undertaking', { method: 'POST', body: JSON.stringify(body) });
export interface SignedUndertaking { id: string; version: string; fullName: string; signedAt: string; driverId: string; name: string; loginCode: string; role: string }
export const signedUndertakings = () => apiFetch<{ version: string; signed: SignedUndertaking[]; waiting: { id: string; name: string; loginCode: string; role: string }[] }>('/undertaking/signed');
export const signedUndertaking = (id: string) =>
  apiFetch<{ undertaking: SignedUndertaking & { signature: string; words: string } }>(`/undertaking/signed/${encodeURIComponent(id)}`);
export const saveMyEmail = (email: string) => apiFetch<{ email: string }>('/auth/email', { method: 'POST', body: JSON.stringify({ email }) });
export const askResetCode = (loginCode: string) =>
  apiFetch<{ said: string }>('/auth/forgot', { method: 'POST', body: JSON.stringify({ loginCode }) });
export const resetWithCode = (loginCode: string, code: string, next: string) =>
  apiFetch<{ ok: true }>('/auth/forgot/reset', { method: 'POST', body: JSON.stringify({ loginCode, code, next }) });

export interface Passkey { id: string; name: string; site: string; addedAt: string; lastUsedAt: string | null }
export const myPasskeys = () => apiFetch<{ site: string | null; passkeys: Passkey[] }>('/passkeys');
export const passkeyRegisterOptions = (code: string) =>
  apiFetch<{ options: Record<string, any> }>('/passkeys/register/options', { method: 'POST', body: JSON.stringify({ code }) });
export const passkeyRegister = (response: unknown, name: string) =>
  apiFetch<{ passkeys: Passkey[] }>('/passkeys/register', { method: 'POST', body: JSON.stringify({ response, name }) });
export const passkeyConfirmOptions = () => apiFetch<{ options: Record<string, any> }>('/passkeys/confirm/options', { method: 'POST', body: '{}' });
export const passkeyConfirm = (response: unknown) =>
  apiFetch<{ key: string; until: string; device: string }>('/passkeys/confirm', { method: 'POST', body: JSON.stringify({ response }) });
export const passkeyRemove = (id: string, code: string) =>
  apiFetch<{ passkeys: Passkey[] }>(`/passkeys/${encodeURIComponent(id)}`, { method: 'DELETE', body: JSON.stringify({ code }) });

/* ── Ops v192.11: the session's passkey, and a worker's view ───────────────────────────────────────────────── */
export interface SessionState { passkeyUntil: string | null; view: { by: string; until: string } | null }
export const sessionState = () => apiFetch<SessionState>('/auth/session');
export interface WorkerView {
  accessToken: string;
  refreshToken: string;
  driver: { id: string; name: string; role: Role };
  view: { by: string; until: string };
}
/** Management opens a worker's view (read-only, an hour). No code while this session's passkey still covers it. */
export const openWorkerView = (id: string, secondaryPassword?: string) =>
  apiFetch<WorkerView>(`/logins/${encodeURIComponent(id)}/view`, { method: 'POST',
    body: JSON.stringify(secondaryPassword ? { secondaryPassword } : {}) });

/* ── Ops v192.12: the SOPs for this login's role, from the office ──────────────────────────────────────────── */
/* Ops v217.6 (W68): "Read and understood" of the version published now: when it was, or that it is still to read. */
export interface SopRead { version: number; at: string }
export interface SopListed { slug: string; code: string; title: string; version: number | null; approvedAt: string | null; read?: SopRead | null; toRead?: boolean }
export interface SopText { slug: string; code: string; title: string; body: string; version: number; approvedBy: string | null; approvedAt: string | null;
  read?: SopRead | null; toRead?: boolean; readBefore?: number | null }
export const listSops = () => apiFetch<{ sops: SopListed[] }>('/sops');
export const getSop = (slug: string) => apiFetch<{ sop: SopText | null }>(`/sops/${encodeURIComponent(slug)}`);
export const markSopRead = (slug: string, version: number) =>
  apiFetch<{ read: SopRead | null }>(`/sops/${encodeURIComponent(slug)}/read`, { method: 'POST', body: JSON.stringify({ version }) });

/* ── Ops v195: Supply Collections — a purchase order fetched from the supplier ── */
export interface CollectionLine {
  lineId: string; sku: string; name: string; supplierCode: string | null; unit: string;
  packQty: number | null; packName: string | null; qty: number;
  got: boolean | null; gotQty: number | null; note: string;
}
export interface SupplyCollection {
  id: string; ref: string; poRef: string; branch: string;
  status: 'sent' | 'collected' | 'short' | 'not_collected' | 'cancelled'; statusWords: string;
  supplier: { name: string; phone: string; address: string; contact: string };
  collectOn: string | null; notes: string; lines: CollectionLine[];
  supplierRef: string; driverNote: string; reportedAt: string | null; photos: number;
}
export interface CollectionReport {
  eventId: string; supplierRef?: string; note?: string;
  lines: { lineId: string; got: boolean; qty: number; note?: string }[];
  photos?: string[];
}
export function getCollections() {
  return apiFetch<{ collections: SupplyCollection[] }>('/collections');
}
export function sendCollectionReport(id: string, body: CollectionReport) {
  return apiFetch<{ recorded: boolean; repeat?: boolean; status: string; statusWords?: string; short?: number }>(`/collections/${id}/report`, {
    method: 'POST',
    body: JSON.stringify(body)
  });
}

/* ── Ops release 12 (v216.8): site evaluations — the technician's notebook on site ── */
export type SurveyStatus = 'requested' | 'in_progress' | 'submitted' | 'revise' | 'approved' | 'blocked' | 'cancelled';
export type SurveyPurpose = 'new_installation' | 'existing_system' | 'resurvey';
export type SurveyAction = 'install' | 'replace' | 'repair' | 'remove' | 'check';
export interface SurveyReading { value?: number | null; how?: 'measured' | 'estimated' | null }
export interface SurveyFacts {
  waterSource?: 'municipal' | 'borehole' | 'rainwater' | 'jojo' | 'mixed' | 'other' | null; waterSourceNote?: string;
  pressure?: SurveyReading; tdsIn?: SurveyReading; tdsOut?: SurveyReading; flow?: SurveyReading; ph?: SurveyReading; hardness?: SurveyReading;
  mainPipeSize?: string; mainPipeType?: string; plumbing?: string; space?: string;
  power?: 'at_hand' | 'extension' | 'none' | null; powerNote?: string; fittedAt?: string; existing?: string; access?: string;
}
export interface SurveyLine {
  id: string; action: SurveyAction; productId?: string | null; code?: string | null; name: string; qty?: number; unit?: string;
  pipeSize?: string; pipeType?: string; fittings?: string; note?: string;
  /** a site work's line: the drawing's figure it was last brought up to date with (siteVision/render.ts worksAgainst) */
  drawn?: string;
}
export interface SurveyNotebook {
  notes?: string; customerWants?: string; facts?: SurveyFacts; lines?: SurveyLine[];
  /** SiteVision Phase 2: a photo's size in pixels and its marks; the layout (Ops' notebook schema 2). */
  /* V10.1 CO-7b: what a photo shows (before, existing, during, after, test, label, diagram), where, the finding, when taken. */
  photos?: { id: string; caption?: string; w?: number | null; h?: number | null; marks?: SvMark[];
    label?: PhotoLabel | null; place?: string; findingId?: string; takenAt?: string }[]; video?: { id: string; caption?: string } | null;
  layout?: SvLayout | null;
  /** The evaluation whose site facts this one started from. */
  from?: string;
}
export interface SurveySummary {
  id: string; ref: string; status: SurveyStatus; statusWords: string; statusReason: string | null; purpose: SurveyPurpose; purposeWords: string;
  depth: 'full' | 'light'; visitOn: string | null; orderRef: string | null; customer: { name: string; address: string | null; area: string | null };
  photos: number; lines: number; draftRev: number; updatedAt: string;
}
export interface SurveyCallOut { orderId: string; ref: string; due: string | null; type: string; notes: string | null; customer: { name: string; address: string | null; area: string | null } }
export interface SurveyDetail {
  id: string; ref: string; status: SurveyStatus; statusWords: string; statusReason: string | null; purpose: SurveyPurpose; purposeWords: string;
  visitOn: string | null; officeNote: string; editable: boolean; draft: SurveyNotebook; draftRev: number; submittedVersion: number | null;
  /** The notebook the office's server keeps (2: a photo's marks and the layout; Ops SiteVision Phase 2). */
  schemaVersion?: number;
  customer: { name: string; phone: string | null; address: string | null; area: string | null };
  order: { id: string; ref: string | null; due: string | null; notes: string | null } | null;
  photos: { id: string; size: number; caption: string | null }[];
  video: { id: string; mime: string; size: number; chunks: number; received: number; complete: boolean } | null;
  previous: { ref: string; at: string; facts: SurveyFacts } | null;
}
export interface SurveyCatalogueItem { id: string; name: string; code: string | null; category: string | null; unit: string | null }

export const getSurveys = () => apiFetch<{ surveys: SurveySummary[]; callOuts: SurveyCallOut[] }>('/surveys');
export const getSurveyCatalogue = () => apiFetch<{ items: SurveyCatalogueItem[] }>('/surveys/catalogue');
export const openSurvey = (body: { orderId?: string; jobId?: string; purpose?: SurveyPurpose }) =>
  apiFetch<{ id: string; ref: string; existing: boolean; survey: SurveyDetail }>('/surveys/open', { method: 'POST', body: JSON.stringify(body) });
export const getSurvey = (id: string) => apiFetch<{ survey: SurveyDetail }>(`/surveys/${id}`);
export const saveSurveyDraft = (id: string, baseRev: number, draft: SurveyNotebook, saveId?: string) =>
  apiFetch<{ draftRev: number; savedAt: string; status: SurveyStatus; statusWords: string; repeat?: boolean }>(`/surveys/${id}/draft${saveId ? `?save=${saveId}` : ''}`, { method: 'PUT', body: JSON.stringify({ baseRev, draft }) });
export const sendSurveyPhoto = (id: string, photoId: string, data: string, caption?: string | null) =>
  apiFetch<{ kept: boolean; repeat: boolean }>(`/surveys/${id}/photos`, { method: 'POST', body: JSON.stringify({ photoId, data, caption: caption || null }) });
export const getSurveyPhoto = (id: string, photoId: string) => apiFetch<{ photo: string }>(`/surveys/${id}/photos/${photoId}`);
export const removeSurveyPhoto = (id: string, photoId: string) => apiFetch<{ removed: boolean }>(`/surveys/${id}/photos/${photoId}`, { method: 'DELETE' });
export const sendSurveyVideoPart = (id: string, videoId: string, part: { mime: string; size: number; chunks: number; idx: number; data: string; caption?: string | null }) =>
  apiFetch<{ received: number; chunks: number; complete: boolean }>(`/surveys/${id}/video/${videoId}`, { method: 'POST', body: JSON.stringify(part) });
export const removeSurveyVideo = (id: string, videoId: string) => apiFetch<{ removed: boolean }>(`/surveys/${id}/video/${videoId}`, { method: 'DELETE' });
export const submitSurvey = (id: string, eventId: string, draft: SurveyNotebook) =>
  apiFetch<{ version: number; repeat: boolean; status: SurveyStatus; statusWords: string; draftRev?: number }>(`/surveys/${id}/submit`, { method: 'POST', body: JSON.stringify({ eventId, draft }) });

/** V10.1 A1: the newest signed Android app on the server (Install the app). */
export interface AndroidBuild { versionCode: number; versionName: string; size: number; sha256: string; uploadedAt: string }
export function getAndroidBuild() {
  return apiFetch<AndroidBuild>('/app-builds/android/latest');
}
/** A download link to it, good for ten minutes (a path on the API). */
export function androidDownloadLink() {
  return apiFetch<{ path: string; versionName: string; expiresAt: string }>('/app-builds/android/link', { method: 'POST' });
}
