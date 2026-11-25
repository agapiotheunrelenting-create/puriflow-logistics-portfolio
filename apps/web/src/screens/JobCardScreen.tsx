import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { CalloutRecord, Customer, DispenserAnswer, DriverCustomer, Finding, JobCard, JobCardMaterial, JobCardMaterialGroup, NotFittedReason, Order } from '@puriflow/shared';
import { addFindingPhoto, findingPhotoProblems, findingPhotoSrc, findingPhotoState, readyNotebook } from '../state/jobNotebook';
import { useSurveys } from '../state/surveyStore';
import { JOB_CARD_MATERIAL_GROUPS, JOB_CARD_MATERIAL_GROUP_SHORT, JOB_CARD_MATERIAL_UNGROUPED_LABEL, JOB_CARD_STATUS_LABEL, NOT_FITTED_REASONS, NOT_FITTED_REASON_SHORT, materialsByGroup,
  calloutProblems, calloutStatement, calloutVersionOf, dispenserChecksProblem, dispenserFailed } from '@puriflow/shared';
import { DispenserChecksCard, DispenserHandBack } from '../components/DispenserChecks';
import { CalloutCard, CalloutReview, TechHistoryCard } from '../components/CalloutCard';
import { useHeader } from '../state/chromeStore';
import { useAuthStore } from '../state/authStore';
import { emailJobCardProgress, getJobPlan, getOrderDetail, getSurveyCatalogue, getVehicles, type EmailTarget, type JobPlan, type SurveyCatalogueItem, type VehicleOption } from '../api/endpoints';
import { ExtraPartPicker, JobPlanDrawing, planWordsByKey } from '../components/JobCardPlan';
import { useLiveData } from '../hooks/useLiveData';
import { RemovedByOffice, stillOpenOnServer } from '../components/RemovedByOffice';
import { NoteEmailCard } from '../components/NoteEmailCard';
import { loadJobCard, loadOrderDetail, queueCheckIn, queueCheckOut, queueClose, queuePatch, usePendingJobCards } from '../state/jobCardOfflineQueue';
import { ApiError } from '../api/client';
import { SignaturePad, type SignaturePadHandle } from '../components/SignaturePad';
import { JobCardPartsChecklist, isPlanPart, officeParts, partsWording } from '../components/JobCardParts';
import { lockedUntil, RescheduledNote } from '../components/Rescheduled';

const TODAY = new Date().toLocaleDateString('en-ZA', { day: 'numeric', month: 'long', year: 'numeric' });

function emptyMaterial(): JobCardMaterial {
  return { description: '', partModel: '', qty: 1, unit: '' };
}

import { noteRecentJob } from '../state/recentJobs';
import { openSurvey } from '../api/endpoints';
import { isNoConnection } from '../state/offlineCopy';

/** Ops release 12: opens (or starts) the site notebook of this job. Starting one needs signal once. */
function SiteNotebookButton({ jobId }: { jobId: string }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  return (
    <div className="card row" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 12 }} data-testid="jobcard-notebook">
      <div style={{ flex: '1 1 160px', minWidth: 0 }}>
        <div className="kicker">Site notebook</div>
        {problem && <div role="alert" className="muted-text" style={{ color: 'var(--pf-danger, #b42318)', marginTop: 4 }}>{problem}</div>}
      </div>
      <button className="btn btn-outline-action" style={{ width: 'auto' }} disabled={busy} data-testid="jobcard-notebook-open"
        onClick={async () => {
          setBusy(true); setProblem('');
          try { const r = await openSurvey({ jobId }); navigate(`/technician/surveys/${r.id}`); }
          catch (err) { setProblem(isNoConnection(err) ? 'Opening it the first time needs signal.' : err instanceof ApiError ? err.message : 'That did not work. Try again.'); }
          finally { setBusy(false); }
        }}>{busy ? 'Opening…' : 'Open the notebook'}</button>
    </div>
  );
}
/** A call-out (with its brief, or one from before it): its booked line is the visit, never a part. */
const isCallout = (o: Pick<Order, 'category' | 'callout'>) => o.category === 'callout' || !!o.callout;

export function JobCardScreen() {
  const { orderId } = useParams<{ orderId: string }>();
  const navigate = useNavigate();
  const technicianName = useAuthStore((s) => s.driver?.name);

  const [order, setOrder] = useState<Order | null>(null);
  const [customer, setCustomer] = useState<Customer | DriverCustomer | null>(null);
  const [jobCard, setJobCard] = useState<JobCard | null>(null);
  const [offline, setOffline] = useState(false);
  const [vehicles, setVehicles] = useState<VehicleOption[]>([]);
  const [materials, setMaterials] = useState<JobCardMaterial[]>([]);
  /* The parts the office listed that the technician has ticked. */
  const [partsDone, setPartsDone] = useState<string[]>([]);
  /* v219.8 (SB218-O5): a dispenser service's checks as answered, and the customer's word that they were told of a Fail. */
  const [checks, setChecks] = useState<DispenserAnswer[]>([]);
  const [told, setTold] = useState(false);
  /* V10.1 CO-1: a call-out's answers, findings and outcome, saved as each is given (typing when it stops). */
  const [callout, setCallout] = useState<CalloutRecord | null>(null);
  /* CO-5 (§C3): the call-out as the server last confirmed it — a step that differs is still on this phone. */
  const [sentCallout, setSentCallout] = useState<CalloutRecord | null>(null);
  const waitingHere = usePendingJobCards((st) => !!orderId && st.pendingOrderIds.includes(orderId));
  const refusedHere = usePendingJobCards((st) => (orderId ? st.pending.find((p) => p.orderId === orderId)?.refused ?? null : null));
  /* An answer the server refused while online (never queued): its step says so until a save goes through. */
  const [calloutRefused, setCalloutRefused] = useState('');
  /* CO-5 Stage C (B1): the confirmed copy comes only from the server — when the phone's queue has sent the job's answers in the
     background, the server's own copy is read again, so nothing reads "sent" that the server did not take. */
  /* N4: only the latest reply counts — each request that may set the sent copy takes a number, and an older one's reply,
     arriving after a newer one's, is ignored. */
  /* V10.1 CO-7b: a finding's photo goes into this job's notebook (labelled), the finding keeps which. */
  const findingPhotos = useMemo(() => (orderId ? {
    add: (f: Finding, file: File) => addFindingPhoto(orderId, f, file),
    src: (photoId: string) => findingPhotoSrc(orderId, photoId),
    state: (photoId: string) => findingPhotoState(orderId, photoId)
  } : null), [orderId]);
  /* Stage C (M3): a v6 call-out's notebook opened quietly while there is signal, so a photo can be taken later with none. */
  useSurveys((s) => s.box);
  const notebookReadied = useRef(false);
  useEffect(() => {
    /* Round 2 (L2): once the card itself is read (its version known), never on the order alone. */
    if (!orderId || notebookReadied.current || !order?.callout || !jobCard || calloutVersionOf(callout) < 6) return;
    notebookReadied.current = true;
    readyNotebook(orderId);
  }, [orderId, order?.callout, callout, jobCard]);
  const sentSeq = useRef(0);
  const sentTaker = () => { const n = ++sentSeq.current; return (rec: CalloutRecord | null) => { if (n === sentSeq.current) setSentCallout(rec); }; };
  const wasWaiting = useRef(false);
  useEffect(() => {
    if (wasWaiting.current && !waitingHere && orderId) {
      /* N3: the copy the queue just had confirmed (kept on the phone with the reply), even when the read itself finds no
         signal. */
      const keep = sentTaker();
      loadJobCard(orderId).then((r) => keep(r.confirmed.calloutRecord ?? null)).catch(() => undefined);
      /* Round 6 (L1): the Save line no longer says "kept on the phone" once the queue has sent it. */
      setSaved((s) => (s?.queued ? { at: new Date().toISOString(), queued: false } : s));
    }
    wasWaiting.current = waitingHere;
  }, [waitingHere, orderId]);
  /* SB-D4 (the owner, 16 November: "Warn, allow"): an installation signed with parts not ticked names them first; the
     technician ticks what was fitted, or says the rest were not fitted. Asked again after any tick changes. */
  const [notFittedOk, setNotFittedOk] = useState(false);
  useEffect(() => { setNotFittedOk(false); }, [partsDone]);
  /* Saves run one after another, so two quick ticks cannot land at the
     server in the wrong order and leave the earlier answer standing. */
  const saveChain = useRef<Promise<unknown>>(Promise.resolve());
  /* CO-5 Stage C round 4 (A): Save progress, check out, close and the e-mail's save join the same chain as the ticks and
     answers, so no two saves are ever on their way at once (a tick made meanwhile goes after, never under it). */
  const inChain = <T,>(fn: () => Promise<T>): Promise<T> => {
    const run = saveChain.current.then(fn, fn);
    saveChain.current = run.catch(() => undefined);
    return run;
  };
  const [notes, setNotes] = useState('');
  /* SiteVision Phase 4: the approved plan behind an installation (its lines and drawing), kept on the phone once read;
     and the price book's names, for a part used beyond the plan. Asked only for a card that carries plan parts. */
  const planParts = (order?.items ?? []).some(isPlanPart);
  /* Asked for every installation: an approved evaluation with a drawing and no part to fit still shows its drawing.
     Its own key only once the card is known: the copy kept for no signal is never overwritten by "none". */
  const mayPlan = planParts || order?.category === 'installation';
  const planData = useLiveData<{ plan: JobPlan | null }>(mayPlan && orderId ? `job-plan-${orderId}` : 'job-plan-none',
    () => (mayPlan && orderId ? getJobPlan(orderId) : Promise.resolve({ plan: null })), 30 * 60_000);
  const plan = mayPlan ? planData.data?.plan ?? null : null;
  /* The card follows a plan: it carries plan parts, or its approved evaluation is behind it. */
  const hasPlan = planParts || !!plan;
  const book = useLiveData<{ items: SurveyCatalogueItem[] }>(hasPlan ? 'survey-catalogue' : 'survey-catalogue-none',
    () => (hasPlan ? getSurveyCatalogue() : Promise.resolve({ items: [] })), 30 * 60_000);
  const [picking, setPicking] = useState(false);
  const [vehicleReg, setVehicleReg] = useState('');
  const [signeeName, setSigneeName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  /* The server said no to opening it — another technician has started it,
     or it is not this login's. Said on the screen, not left blank. */
  const [refused, setRefused] = useState('');
  const [emailTo, setEmailTo] = useState<EmailTarget | undefined>(undefined);
  /* v99 (the office, image 12): Save progress saves, says "Progress saved",
     and the card then reads as saved until Make changes opens it again.
     A card saved before opens saved; one with nothing saved opens for work. */
  const [editing, setEditing] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<{ at: string; queued: boolean } | null>(null);
  const [saveErr, setSaveErr] = useState('');

  useHeader('Job card', customer?.name ?? '');

  const custRef = useRef<SignaturePadHandle>(null);
  const techRef = useRef<SignaturePadHandle>(null);
  const [custInk, setCustInk] = useState(false);
  const [techInk, setTechInk] = useState(false);

  useEffect(() => {
    if (!orderId) return;
    loadOrderDetail(orderId).then((r) => {
      setOrder(r.order);
      setCustomer(r.customer);
      /* v140: Home's Recently opened. */
      noteRecentJob(useAuthStore.getState().driver?.id, { orderId: r.order.id, name: r.customer?.name ?? '', reference: r.order.reference, path: `/jobcard/${r.order.id}` });
      setEmailTo(r.emailTo);
      setOffline((o) => o || r.offline);
    }).catch((e) => setRefused(e instanceof Error ? e.message : 'This job could not be opened.'));
    const keepSent = sentTaker();
    loadJobCard(orderId).then((r) => {
      setJobCard(r.jobCard);
      setEditing((e) => (e === null ? !r.jobCard.progressSavedAt : e));
      if (r.jobCard.progressSavedAt) setSaved((v) => v ?? { at: r.jobCard.progressSavedAt!, queued: false });
      setMaterials(r.jobCard.materials);
      setPartsDone(r.jobCard.partsDone ?? []);
      setChecks(r.jobCard.dispenserAnswers ?? []);
      setCallout(r.jobCard.calloutRecord ?? null);
      keepSent(r.confirmed.calloutRecord ?? null);
      setNotes(r.jobCard.jobNotes);
      setVehicleReg(r.jobCard.vehicleRegistration ?? '');
      setOffline((o) => o || r.offline);
    }).catch((e) => setRefused(e instanceof Error ? e.message : 'This job could not be opened.'));
    getVehicles()
      .then((r) => setVehicles(r.vehicles))
      .catch(() => setVehicles([]));
  }, [orderId]);

  /* Round 3 (L1): a call-out card saved before this release may hold its booked line (the visit, never a part): it is taken
     out of the card's lines once, when the card and the job are both read, so it is neither held for a group nor sent to
     the office as a part. Only a line exactly as booked (no part number from the book, no group). */
  const bookedDropped = useRef<string | null>(null);
  useEffect(() => {
    if (!order || !jobCard || !isCallout(order) || jobCard.status === 'closed' || bookedDropped.current === order.id) return;
    bookedDropped.current = order.id;
    /* Round 4 (LOW-B): only the visit's own line (Ops' word for it, as its CALL_OUT_SQL reads it) — never another line the
       office put on an older call-out (a part the technician kept stays). */
    const booked = new Set(order.items.filter((i) => !i.ref && /call[\s-]?out|site visit/i.test(i.productName)).map((i) => i.productName.trim()));
    setMaterials((rows) => (rows.some((m) => !m.productId && !m.group && booked.has(m.description.trim()))
      ? rows.filter((m) => !(!m.productId && !m.group && booked.has(m.description.trim()))) : rows));
  }, [order, jobCard]);

  // Seed the materials table from the order's line items the first time there's nothing saved
  // yet — a starting point the technician edits, not a locked list.
  useEffect(() => {
    if (!order || !jobCard) return;
    // A job card the office listed parts on has its tick list for those;
    // the materials table is then for anything used beyond them.
    if (officeParts(order).length > 0) return;
    /* CO-8b (Stage C, the sweep): a call-out's booked line is the visit itself ("Call-out / site visit"), never a part. */
    if (isCallout(order)) return;
    if (jobCard.materials.length > 0 || materials.length > 0) return;
    setMaterials(order.items.map((i) => ({ description: i.productName, partModel: '', qty: i.qtyOrdered, unit: '' })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order, jobCard]);

  if (refused && (!order || !customer || !jobCard)) {
    return (
      <div className="screen">
        <div className="card stack--sm" data-testid="jobcard-refused" style={{ borderLeft: '3px solid var(--pf-amber-ink)', padding: 16 }}>
          <div style={{ font: '600 15px Inter', color: 'var(--pf-ink)' }}>{refused}</div>
          <div className="muted-text">It stays with them. If it should be yours, ask the office to pass it to you.</div>
          <button className="btn btn-secondary" onClick={() => navigate(-1)}>Back</button>
        </div>
      </div>
    );
  }
  if (!order || !customer || !jobCard) return <div className="screen" />;
  /* v107 (DRV-09/10): withdrawn or recorded by the office while it was open here. */
  if (order.status === 'cancelled') return <RemovedByOffice order={order} back="/technician" />;

  const closed = jobCard.status === 'closed';
  /* Saved and not being changed: the fields read, they do not take typing. */
  const locked = closed || editing === false;
  const parts = officeParts(order);
  const hasChecklist = parts.length > 0;
  const words = partsWording(order.category);
  const canCheckOut = jobCard.status === 'in_progress' && !jobCard.checkOutAt;
  const canClose = !!jobCard.checkInAt && !!jobCard.checkOutAt && !closed;
  const dispenser = order.dispenserCheck ?? null;
  const checksProblem = dispenserChecksProblem(dispenser, checks);
  const checksFailed = dispenserFailed(dispenser, checks).length > 0;
  const brief = order.callout ?? null;
  /* CO-7b Stage C (H2): a finding's photo counts only while it is in the job's notebook on this phone. */
  const photoStill = brief && orderId ? findingPhotoProblems(orderId, callout, calloutVersionOf(callout)) : [];
  const calloutStill = brief ? [...calloutProblems(brief, callout), ...photoStill] : [];

  async function doCheckIn() {
    if (!orderId) return;
    setBusy(true);
    setErr('');
    try {
      /* Round 5: on the save chain too, so a tick made just before never reaches the server ahead of the check-in. */
      const r = await inChain(() => queueCheckIn(orderId));
      setJobCard(r.jobCard);
      setOffline((o) => o || r.queued);
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Could not check in. Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function doCheckOut() {
    if (!orderId) return;
    setBusy(true);
    setErr('');
    try {
      const r = await inChain(async () => { await saveProgress(); return queueCheckOut(orderId); });
      setJobCard(r.jobCard);
      setOffline((o) => o || r.queued);
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Could not check out. Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function saveProgress(next?: { partsDone?: string[]; checks?: DispenserAnswer[]; callout?: CalloutRecord }) {
    if (!orderId) return;
    const keep = sentTaker();
    const r = await queuePatch(orderId, {
      jobNotes: notes,
      materials: materials.filter((m) => m.description.trim().length > 0),
      vehicleRegistration: vehicleReg || null,
      ...(hasChecklist ? { partsDone: next?.partsDone ?? partsDone } : {}),
      ...(dispenser ? { dispenserAnswers: next?.checks ?? checks } : {}),
      ...(brief && (next?.callout ?? callout) ? { calloutRecord: (next?.callout ?? callout)! } : {})
    });
    setJobCard(r.jobCard);
    setOffline((o) => o || r.queued);
    /* CO-5 (§C3): what the server took is sent; what was queued still waits on the phone. */
    if (!r.queued) keep(r.jobCard.calloutRecord ?? null);
  }

  /* The Save progress button: it says it is saving, says when it has, and
     says why when it could not — never nothing. */
  async function onSaveProgress() {
    if (!orderId || saving) return;
    setSaving(true);
    setSaveErr('');
    try {
      const keep = sentTaker();
      const r = await inChain(() => queuePatch(orderId, {
        jobNotes: notes,
        materials: materials.filter((m) => m.description.trim().length > 0),
        vehicleRegistration: vehicleReg || null,
        ...(hasChecklist ? { partsDone } : {}),
        ...(dispenser ? { dispenserAnswers: checks } : {}),
        ...(brief && callout ? { calloutRecord: callout } : {}),
        /* v105: the office is told how far the card has got (Ops' job panel). */
        announce: true
      }));
      setJobCard(r.jobCard);
      setOffline((o) => o || r.queued);
      if (!r.queued) keep(r.jobCard.calloutRecord ?? null);
      setSaved({ at: !r.queued && r.jobCard.progressSavedAt ? r.jobCard.progressSavedAt : new Date().toISOString(), queued: r.queued });
      setEditing(false);
    } catch (e) {
      setSaveErr(e instanceof ApiError ? e.message : 'Could not save progress. Check the connection and try again — nothing you typed is lost.');
    } finally {
      setSaving(false);
    }
  }

  /* A tick is saved the moment it is made — the answer the office acts
     on should not depend on remembering to press Save. */
  function togglePart(itemId: string) {
    const next = partsDone.includes(itemId) ? partsDone.filter((x) => x !== itemId) : [...partsDone, itemId];
    setPartsDone(next);
    saveChain.current = saveChain.current
      .then(() => saveProgress({ partsDone: next }))
      .catch(() => setErr('Could not save that tick. It will be saved with the job card.'));
  }

  /* v219.8: a check is saved when it is answered (a note when the typing stops), as a tick is. */
  function answerChecks(next: DispenserAnswer[], settled: boolean) {
    setChecks(next);
    if (!settled) return;
    saveChain.current = saveChain.current
      .then(() => saveProgress({ checks: next }))
      .catch(() => setErr('Could not save that check. It will be saved with the job card.'));
  }

  /* V10.1 CO-1: a call-out's answer is saved when it is given (a note when the typing stops), as a check is. */
  function answerCallout(next: CalloutRecord, settled: boolean) {
    setCallout(next);
    if (!settled) return;
    saveChain.current = saveChain.current
      .then(() => saveProgress({ callout: next }))
      .then(() => setCalloutRefused(''))
      .catch((e) => {
        const why = e instanceof ApiError && e.status >= 400 && e.status < 500 ? e.message : 'could not reach the office';
        setCalloutRefused(why);
        setErr(e instanceof ApiError && e.status >= 400 && e.status < 500 ? `That answer was not saved: ${e.message}` : 'Could not save that answer. Try again.');
      });
  }

  async function doClose() {
    if (!orderId || !canClose) return;
    setBusy(true);
    setErr('');
    try {
      /* v107 (DRV-09): never closed once the office has withdrawn or recorded it. */
      const live = await stillOpenOnServer(() => getOrderDetail(orderId));
      if (live?.status === 'cancelled') { setOrder(live); return; }
      const payload = {
        signeeName: signeeName || 'Signed on site',
        customerSignature: custRef.current?.toDataURL() ?? '',
        technicianSignature: techRef.current?.toDataURL() ?? '',
        ...(dispenser && checksFailed ? { toldOfFail: told } : {})
      };
      const r = await inChain(async () => { await saveProgress(); return queueClose(orderId, payload); });
      navigate(r.queued ? '/technician' : `/jobcard-summary/${orderId}`);
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Could not complete the job card. Try again.');
    } finally {
      setBusy(false);
    }
  }

  function updateMaterial(index: number, patch: Partial<JobCardMaterial>) {
    setMaterials((m) => m.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  const closeBlocked: string[] = [];
  /* v219.9.2 (PF-2611-00155: signed on site, never completed — Ops heard nothing): the Still required box names Check in and
     Check out too, as the tutorial says it does ("If anything's missing, the Still required box says what"); before, the
     customer could sign with the job not checked out, and only a grey line said why Complete stayed off. */
  if (!closed && !jobCard.checkInAt) closeBlocked.push('Check in');
  else if (!closed && !jobCard.checkOutAt) closeBlocked.push('Check out');
  if (dispenser && checksProblem) closeBlocked.push('every check answered, with a note on each Fail');
  if (dispenser && checksFailed && !told) closeBlocked.push("the customer's word that they were told what failed");
  /* V10.1 CO-1: the call-out card's own still-required list stands in Before the customer signs; named here once. */
  if (calloutStill.length) closeBlocked.push('the call-out card (see Still required above)');
  const unticked = order.category === 'installation' && hasChecklist && !closed ? parts.filter((p) => !partsDone.includes(p.id)) : [];
  if (unticked.length && !notFittedOk) closeBlocked.push('your word on the parts not ticked');
  /* V10.1 CO-8 (§I): what each line is (inspected, installed, replaced, fittings, consumables or not fitted) — the office
     takes only the used ones off stock. */
  const ungrouped = closed ? 0 : materials.filter((m) => m.description.trim().length > 0 && !m.group).length;
  if (ungrouped) closeBlocked.push(`a group on every material line (${ungrouped} without)`);
  if (!custInk) closeBlocked.push('the customer signature');
  if (!techInk) closeBlocked.push('your technician signature');

  return (
    <div className="screen">
      {offline && (
        <div style={{ border: '1px solid var(--pf-amber-line, var(--pf-border-strong))', background: 'var(--pf-amber-bg, var(--pf-inset))', borderRadius: 8, padding: '12px 14px', font: '500 13px/1.45 Inter', color: 'var(--pf-amber-ink)' }}>
          Working offline — check-in, check-out, notes and closing are saved on this device and will sync automatically once you're back online.
        </div>
      )}

      <div className="card">
        <div className="row row--between" style={{ alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <div>
            <div className="kicker">Job card no.</div>
            <div style={{ font: '700 18px Inter', color: 'var(--pf-brand)', marginTop: 4 }}>{jobCard.jobCardNo}</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div className="kicker">Job status</div>
            <span className={`chip ${closed ? 'chip--completed' : jobCard.status === 'in_progress' ? 'chip--inprogress' : 'chip--pending'}`}>
              {JOB_CARD_STATUS_LABEL[jobCard.status]}
            </span>
          </div>
        </div>
        <div className="muted-text" style={{ marginTop: 10 }}>Date of service: {TODAY}</div>
      </div>

      {/* V10.1 CO-1: the customer's systems and past visits, read before going (kept on the phone for no signal). */}
      {order.techHistory && <TechHistoryCard history={order.techHistory} brief={brief} />}

      {/* Ops release 12: the site notebook for this job (what was found, the site's facts, what is needed, photos and video). */}
      <SiteNotebookButton jobId={order.id} />

      <div className="card stack--sm">
        <div className="kicker">Customer details</div>
        {[
          { label: 'Client', value: customer.name },
          { label: 'Site / address', value: customer.address },
          { label: 'Area', value: customer.place || customer.area }
        ].map((f) => (
          <div key={f.label} className="row row--between" style={{ alignItems: 'baseline', borderTop: '1px solid var(--pf-hairline)', paddingTop: 8 }}>
            <div style={{ font: '500 12px Inter', color: 'var(--pf-muted)' }}>{f.label}</div>
            <div style={{ font: '500 14px Inter', color: 'var(--pf-ink)', textAlign: 'right' }}>{f.value}</div>
          </div>
        ))}
      </div>

      <div className="card stack--sm">
        <div className="kicker">Technician & scheduling</div>
        <div className="row row--between" style={{ borderTop: '1px solid var(--pf-hairline)', paddingTop: 10 }}>
          <div style={{ font: '500 13px Inter', color: 'var(--pf-ink-2)' }}>Technician</div>
          <div style={{ font: '600 14px Inter', color: 'var(--pf-ink)' }}>{technicianName}</div>
        </div>
        <div className="row row--between" style={{ borderTop: '1px solid var(--pf-hairline)', paddingTop: 10 }}>
          <div style={{ font: '500 13px Inter', color: 'var(--pf-ink-2)' }}>Checked in</div>
          <div style={{ font: '600 14px Inter', color: 'var(--pf-ink)' }}>{jobCard.checkInAt ? new Date(jobCard.checkInAt).toLocaleTimeString('en-ZA') : '—'}</div>
        </div>
        <div className="row row--between" style={{ borderTop: '1px solid var(--pf-hairline)', paddingTop: 10 }}>
          <div style={{ font: '500 13px Inter', color: 'var(--pf-ink-2)' }}>Checked out</div>
          <div style={{ font: '600 14px Inter', color: 'var(--pf-ink)' }}>{jobCard.checkOutAt ? new Date(jobCard.checkOutAt).toLocaleTimeString('en-ZA') : '—'}</div>
        </div>
        <div className="row row--between" style={{ borderTop: '1px solid var(--pf-hairline)', paddingTop: 10 }}>
          <div style={{ font: '500 13px Inter', color: 'var(--pf-ink-2)' }}>Total hours</div>
          <div style={{ font: '600 14px Inter', color: 'var(--pf-ink)' }}>{jobCard.totalHours ?? '—'}</div>
        </div>
        {!closed && lockedUntil(order) && !jobCard.checkInAt && (
          <div style={{ marginTop: 6 }}><RescheduledNote day={lockedUntil(order)!} why={order.opensWhy} /></div>
        )}
        {!closed && (
          <div className="row" style={{ marginTop: 6 }}>
            {!jobCard.checkInAt && !lockedUntil(order) && (
              <button className="btn btn-primary" disabled={busy} onClick={doCheckIn}>Check in</button>
            )}
            {canCheckOut && (
              <button className="btn btn-primary" disabled={busy} onClick={doCheckOut}>Check out</button>
            )}
          </div>
        )}
      </div>

      {closed && (
        <div className="card stack--sm">
          <div className="kicker">Closed job card</div>
          <div className="muted-text">This job card is signed and locked. Open it to print or save a PDF copy.</div>
          <button className="btn btn-primary" onClick={() => navigate(`/jobcard-note/${order.id}`)}>Open job card</button>
        </div>
      )}

      <div className="card">
        {/* v113 (WT-18): what the job is for, then the system it is on. */}
        <div className="kicker" data-testid="jobcard-purpose">{order.typeLabel}</div>
        <div style={{ font: '600 16px Inter', color: 'var(--pf-brand)', marginTop: 6 }}>{order.serviceType ?? order.typeLabel}</div>
        {/* v135: the customer bought the filters; the visit is the labour. */}
        {order.labourOnly && (
          <div data-testid="jobcard-labour-only" className="chip" style={{ marginTop: 10, display: 'inline-flex', gap: 6, alignItems: 'center',
            background: 'var(--pf-amber-soft, #FFF4DC)', color: 'var(--pf-amber-ink)', borderRadius: 999, padding: '4px 10px', font: '600 12.5px Inter' }}>
            Customer's own filters · labour only · take nothing from stock
          </div>
        )}
      </div>

      {plan && <JobPlanDrawing plan={plan} />}
      <JobCardPartsChecklist order={order} partsDone={partsDone} onToggle={togglePart} readOnly={locked} planWords={planWordsByKey(plan)} />
      {dispenser && <DispenserChecksCard def={dispenser} answers={checks} onChange={answerChecks} readOnly={locked || !jobCard.checkInAt} />}
      {brief && orderId && <CalloutCard orderId={orderId} brief={brief} record={callout} onChange={answerCallout} readOnly={locked || !jobCard.checkInAt} history={order.techHistory ?? null}
        sent={sentCallout}
        unsentWords={refusedHere ? `Not sent — refused: ${refusedHere.message}. Retry from the home screen.`
          : waitingHere ? 'On this phone — sends when there is signal' : calloutRefused ? `Not sent — ${calloutRefused}` : 'Sending…'}
        photos={findingPhotos} />}

      <div className="card stack--sm">
        <div className="row row--between" style={{ alignItems: 'baseline' }}>
          <div className="kicker" data-testid="jobcard-materials-title">{hasPlan ? 'What changed' : hasChecklist ? 'Other materials and parts' : 'Materials and parts'}</div>
          {!locked && (
            <div className="row" style={{ gap: 6 }}>
              {hasPlan && (
                <button className="btn-ghost btn" data-testid="jobcard-extra-add" style={{ width: 'auto', minHeight: 36 }} onClick={() => setPicking((p) => !p)}>
                  + From the price book
                </button>
              )}
              <button className="btn-ghost btn" style={{ width: 'auto', minHeight: 36 }} onClick={() => setMaterials((m) => [...m, emptyMaterial()])}>
                + Add row
              </button>
            </div>
          )}
        </div>
        {hasPlan && picking && !locked && (
          <ExtraPartPicker items={book.data?.items ?? []} onPick={(m) => { setMaterials((rows) => [...rows, m]); setPicking(false); }} />
        )}
        {materials.length === 0 && !hasPlan && (
          <div className="muted-text">{hasChecklist ? 'Anything used beyond the parts above.' : 'No materials recorded yet.'}</div>
        )}
        {/* V10.1 CO-8 (§I): each line under its group; the technician says what each is. A line from before CO-8 has none
            (it was used, as it always read) until a group is picked. */}
        {materialsByGroup(materials).map((g) => (
          <div key={g.group ?? 'none'} className="stack--sm" data-testid="jobcard-material-group" data-group={g.group ?? ''}>
            <div style={{ font: '600 12px Inter', letterSpacing: '.04em', color: g.group ? 'var(--pf-ink-2)' : 'var(--pf-amber-ink)', marginTop: 8 }}>
              {g.group ? g.label : locked ? JOB_CARD_MATERIAL_UNGROUPED_LABEL : 'No group yet'}
            </div>
            {g.lines.map(({ line: m, index: i }) => (
              <div key={i} data-testid="jobcard-material" data-group={m.group ?? ''} style={{ display: 'grid', gap: 8, borderTop: '1px solid var(--pf-hairline)', paddingTop: 10 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto auto', gap: 8, alignItems: 'center' }}>
                  <input className="input" placeholder="Description" disabled={locked || !!m.productId} data-from-book={m.productId ? '' : undefined} value={m.description} onChange={(e) => updateMaterial(i, { description: e.target.value })} />
                  <input className="input" placeholder="Part / model no." disabled={locked || !!m.productId} value={m.partModel} onChange={(e) => updateMaterial(i, { partModel: e.target.value })} />
                  <input className="input" style={{ width: 64 }} type="number" min={0} disabled={locked} value={m.qty} onChange={(e) => updateMaterial(i, { qty: Number(e.target.value) || 0 })} />
                  {!locked && (
                    <button className="btn-danger-outline btn" style={{ width: 'auto', minHeight: 36 }} onClick={() => setMaterials((rows) => rows.filter((_, ix) => ix !== i))}>
                      Remove
                    </button>
                  )}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: m.group === 'not-fitted' ? '1fr 1fr' : '1fr', gap: 8 }}>
                  <select className="input" aria-label="What it is" data-testid="jobcard-material-pick" disabled={locked} value={m.group ?? ''}
                    onChange={(e) => { const group = e.target.value as JobCardMaterialGroup; updateMaterial(i, { group, reason: group === 'not-fitted' ? m.reason : undefined }); }}>
                    <option value="" disabled>What is it?</option>
                    {JOB_CARD_MATERIAL_GROUPS.map((k) => <option key={k} value={k}>{JOB_CARD_MATERIAL_GROUP_SHORT[k]}</option>)}
                  </select>
                  {m.group === 'not-fitted' && (
                    <select className="input" aria-label="Why not fitted" data-testid="jobcard-material-reason" disabled={locked} value={m.reason ?? ''}
                      onChange={(e) => updateMaterial(i, { reason: (e.target.value || undefined) as NotFittedReason | undefined })}>
                      <option value="">Why?</option>
                      {NOT_FITTED_REASONS.map((k) => <option key={k} value={k}>{NOT_FITTED_REASON_SHORT[k]}</option>)}
                    </select>
                  )}
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>

      <div className="card stack--sm">
        <div className="kicker">Job description & technician notes</div>
        <textarea className="textarea" rows={4} disabled={locked} placeholder="What was done, and anything the office should know" value={notes} onChange={(e) => setNotes(e.target.value)} />
        <div className="kicker" style={{ marginTop: 6 }}>Vehicle</div>
        <select className="input" disabled={locked} value={vehicleReg} onChange={(e) => setVehicleReg(e.target.value)}>
          <option value="">Not applicable</option>
          {vehicles.map((v) => (
            <option key={v.registration} value={v.registration}>{v.registration} — {v.description}</option>
          ))}
        </select>
        {!closed && editing !== false && (
          <>
            <button className="btn-outline-action btn" data-testid="save-progress" disabled={saving} onClick={onSaveProgress}>
              {saving ? 'Saving…' : 'Save progress'}
            </button>
            {saveErr && (
              <div role="alert" data-testid="save-progress-error" style={{ border: '1px solid var(--pf-red-line)', background: 'var(--pf-red-bg)', borderRadius: 8, padding: '10px 12px', font: '500 13px/1.45 Inter', color: 'var(--pf-red-ink)' }}>
                {saveErr}
              </div>
            )}
          </>
        )}
        {!closed && editing === false && (
          <div className="progress-saved" role="status" data-testid="progress-saved">
            <div className="progress-saved__text">
              <div style={{ font: '600 14px Inter', color: 'var(--pf-green-ink)' }}>
                ✓ Progress saved{saved ? ` · ${new Date(saved.at).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' })}` : ''}
              </div>
              <div className="muted-text" style={{ marginTop: 2 }}>
                {saved?.queued
                  ? 'Saved on this phone. It reaches the office as soon as you are back online.'
                  : 'The office can see it. Open it again any time to carry on.'}
              </div>
            </div>
            <button className="btn btn-secondary" data-testid="make-changes" style={{ width: 'auto' }} onClick={() => { setEditing(true); setSaveErr(''); }}>
              Make changes
            </button>
          </div>
        )}
      </div>

      {jobCard.status === 'in_progress' && !closed && (
        <NoteEmailCard
          title="Progress update"
          intro="This job is still in progress. You can email the customer an update on work so far without closing the job card."
          blockedNote={offline ? 'Emailing a progress update needs a connection — try again once you\'re back online.' : null}
          noun="progress update"
          emailLabel="Email progress update"
          customerName={customer?.name ?? 'this customer'}
          target={emailTo}
          alreadySentTo={jobCard.progressEmailSentTo}
          send={async (to) => { await inChain(() => saveProgress()); return emailJobCardProgress(orderId!, to); }}
        />
      )}

      {!closed && (
        <>
          {dispenser && <DispenserHandBack def={dispenser} answers={checks} told={told} onTold={setTold} />}
          {brief && <CalloutReview brief={brief} record={callout} more={photoStill} />}
          <div className="card stack--sm">
            <div className="row row--between" style={{ alignItems: 'baseline' }}>
              <div className="kicker">Customer signature</div>
              <span className={`chip ${custInk ? 'chip--completed' : 'chip--pending'}`}>{custInk ? 'Captured' : 'Awaiting signature'}</span>
            </div>
            {/* §J3 (Stage C round 3): the customer sees the words they sign, as the card prints them (a call-out's and a
                dispenser's stand above, in Before the customer signs and the hand-back). */}
            {!brief && !dispenser && (
              <div className="cc-statement" data-testid="sign-statement">{order.category === 'callout' ? calloutStatement('inspection') : 'I confirm the work was completed satisfactorily.'}</div>
            )}
            <input className="input" placeholder="Name of person signing" value={signeeName} onChange={(e) => setSigneeName(e.target.value)} />
            <SignaturePad ref={custRef} label="Customer signature" onInkChange={setCustInk} />
            <div className="row" style={{ gap: 8 }}>
              <button className="btn-ghost btn" disabled={!custInk} onClick={() => custRef.current?.undo()}>Undo</button>
              <button className="btn-ghost btn" disabled={!custInk} onClick={() => custRef.current?.clear()}>Clear</button>
            </div>
          </div>

          <div className="card stack--sm">
            <div className="row row--between" style={{ alignItems: 'baseline' }}>
              <div className="kicker">Technician signature — {technicianName}</div>
              <span className={`chip ${techInk ? 'chip--completed' : 'chip--pending'}`}>{techInk ? 'Captured' : 'Awaiting signature'}</span>
            </div>
            <SignaturePad ref={techRef} label="Technician signature" onInkChange={setTechInk} />
            <div className="row" style={{ gap: 8 }}>
              <button className="btn-ghost btn" disabled={!techInk} onClick={() => techRef.current?.undo()}>Undo</button>
              <button className="btn-ghost btn" disabled={!techInk} onClick={() => techRef.current?.clear()}>Clear</button>
            </div>
          </div>

          {err && (
            <div style={{ border: '1px solid var(--pf-red-line)', background: 'var(--pf-red-bg)', borderRadius: 8, padding: '12px 14px', font: '500 13px/1.45 Inter', color: 'var(--pf-red-ink)' }}>
              {err}
            </div>
          )}
          {canClose && hasChecklist && partsDone.length === 0 && !unticked.length && (
            <div className="muted-text" style={{ color: 'var(--pf-amber-ink)' }}>{words.none}</div>
          )}
          {canClose && unticked.length > 0 && (
            <div data-testid="jobcard-unticked" style={{ border: '1px solid var(--pf-amber-line, var(--pf-border-strong))', background: 'var(--pf-amber-bg, var(--pf-inset))', borderRadius: 8, padding: '14px 16px' }}>
              <div className="kicker">Not ticked</div>
              <div style={{ font: '500 14px/1.5 Inter', color: 'var(--pf-amber-ink)', marginTop: 6 }}>{unticked.map((p) => p.productName).join(', ')}</div>
              <label className="row" style={{ gap: 10, marginTop: 10, minHeight: 44, alignItems: 'center', cursor: 'pointer' }}>
                <input type="checkbox" data-testid="jobcard-not-fitted" checked={notFittedOk} onChange={(e) => setNotFittedOk(e.target.checked)} style={{ width: 22, height: 22 }} />
                <span style={{ font: '600 14px Inter' }}>{unticked.length === 1 ? 'This was not fitted' : 'These were not fitted'}</span>
              </label>
            </div>
          )}
          {closeBlocked.length > 0 && (
            <div style={{ border: '1px solid var(--pf-border-strong)', background: 'var(--pf-surface)', borderRadius: 8, padding: '14px 16px' }}>
              <div className="kicker">Still required</div>
              <div style={{ font: '500 14px/1.5 Inter', color: 'var(--pf-red-ink)', marginTop: 6 }}>This job card still needs {closeBlocked.join(', ')}.</div>
            </div>
          )}
          {/* The step it waits for, in reach where Complete is (the same Check out as at the top). */}
          {canCheckOut && (
            <button className="btn btn-outline-action" data-testid="jobcard-checkout-foot" disabled={busy} onClick={doCheckOut}>Check out</button>
          )}
          <button className="btn btn-primary" disabled={busy || !canClose || closeBlocked.length > 0} onClick={doClose}>
            Complete job card
          </button>
        </>
      )}
    </div>
  );
}
