import { findingNeedsPhoto, type CalloutRecord, type Finding, type FindingPhoto } from '@puriflow/shared';
import { openSurvey } from '../api/endpoints';
import { surveyBoxKey, useSurveys } from './surveyStore';
import { imageSize, shrinkPhoto } from './photo';
import { isNoConnection } from './offlineCopy';

/**
 * V10.1 CO-7b (spec §J3): a call-out finding's photo is kept in the job's own site notebook (one store of the job's
 * photos, labelled, sent to the office with the notebook and kept on the phone until then); the finding keeps which.
 * With signal the office's copy of the notebook is always read first (a photo never goes onto an old copy); with none the
 * phone's own copy is used. The notebook is opened quietly when the card loads with signal (CO-7b Stage C M3), so a first
 * photo taken later in a plant room with no signal still has somewhere to go.
 */
const KEY = (jobId: string) => `pf-job-notebook:${jobId}`;
const remembered = (jobId: string): string | null => { try { return localStorage.getItem(KEY(jobId)); } catch { return null; } };
const CLOSED = 'The job’s notebook is with the office now; a photo cannot be added to it.';

export async function notebookOf(jobId: string): Promise<string> {
  await useSurveys.getState().load();
  const known = remembered(jobId);
  const local = () => {
    const d = known ? useSurveys.getState().box.drafts[known] : undefined;
    if (!known || !d) return null;
    if (d.closed) throw new Error(CLOSED);
    return known;
  };
  let r: Awaited<ReturnType<typeof openSurvey>>;
  try { r = await openSurvey({ jobId }); }
  catch (err) {
    if (!isNoConnection(err)) throw err;
    const id = local();
    if (id) return id;
    throw new Error('The first photo of a job needs signal (it opens the job’s notebook).');
  }
  /* The office's copy (adopt keeps what this phone has not sent yet). Outside the try: a closed notebook is the office's
     answer, never taken for no signal. */
  useSurveys.getState().adopt(r.id, { draft: r.survey.draft, draftRev: r.survey.draftRev, editable: r.survey.editable, statusWords: r.survey.statusWords });
  try { localStorage.setItem(KEY(jobId), r.id); } catch { /* found again next time with signal */ }
  if (!r.survey.editable) throw new Error(CLOSED);
  return r.id;
}

/** Opened quietly while there is signal (the card loading), so photos can be taken later with none. Never throws. */
export function readyNotebook(jobId: string): void {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  void notebookOf(jobId).catch(() => undefined);
}

export async function addFindingPhoto(jobId: string, f: Finding, file: File): Promise<FindingPhoto> {
  const surveyId = await notebookOf(jobId);
  /* Stage C round 2 (L5): a phone whose storage cannot be read keeps nothing — said, never a photo held only in memory. */
  if (!useSurveys.getState().loaded) throw new Error('This phone cannot keep the photo right now (its storage could not be read). Try again.');
  const takenAt = new Date().toISOString();
  const data = await shrinkPhoto(file);
  const size = await imageSize(data);
  const id = await useSurveys.getState().addPhoto(surveyId, data, size, { label: 'existing', place: f.where, findingId: f.id, takenAt });
  if (!id) throw new Error('The notebook holds 30 photos at most. Remove one there first.');
  return { id, label: 'existing', takenAt };
}

export type FindingPhotoState = 'sent' | 'waiting' | 'refused' | 'gone' | 'unknown';
/** Where a finding's photo stands: still on the phone, sent, refused by the office, or no longer in the notebook. */
export function findingPhotoState(jobId: string, photoId: string): { state: FindingPhotoState; why?: string; label?: string | null; place?: string } {
  const surveyId = remembered(jobId);
  const st = useSurveys.getState();
  if (!surveyId || !st.loaded || st.loadedKey !== surveyBoxKey()) return { state: 'unknown' };
  const d = st.box.drafts[surveyId];
  const inBook = d?.draft.photos?.find((p) => p.id === photoId);
  const job = st.box.photos.find((p) => p.photoId === photoId);
  const meta = inBook ? { label: inBook.label ?? null, place: inBook.place } : {};
  if (job?.refused) return { state: 'refused', why: job.refused, ...meta };
  if (job) return { state: 'waiting', ...meta };
  if (d && !inBook) return { state: 'gone' };
  return { state: inBook ? 'sent' : 'unknown', ...meta };
}

/** CO-7b Stage C (H2): a finding that needs a photo counts only one still in the job's notebook on this phone. */
export function findingPhotoProblems(jobId: string, rec: CalloutRecord | null, version: number): string[] {
  if (!rec) return [];
  return rec.findings.flatMap((f, i) => {
    if (!findingNeedsPhoto(f, version) || String(f.noPhotoWhy ?? '').trim()) return [];
    const photos = f.photos ?? [];
    if (!photos.length) return [];   /* asked by calloutProblems already */
    const left = photos.filter((p) => findingPhotoState(jobId, p.id).state !== 'gone' && findingPhotoState(jobId, p.id).state !== 'refused');
    return left.length ? [] : [`The photo of finding ${i + 1} is not in the notebook: add another, or say why there is none`];
  });
}

export async function findingPhotoSrc(jobId: string, photoId: string): Promise<string | null> {
  const surveyId = remembered(jobId);
  if (!surveyId) return null;
  try { await useSurveys.getState().load(); return await useSurveys.getState().photoData(surveyId, photoId); } catch { return null; }
}
