import { del, get, set } from 'idb-keyval';
import { create } from 'zustand';
import type { PhotoLabel } from '@puriflow/shared';
import { ApiError } from '../api/client';
import {
  getSurveyPhoto, removeSurveyPhoto, removeSurveyVideo, saveSurveyDraft, sendSurveyPhoto, sendSurveyVideoPart, submitSurvey,
  type SurveyNotebook
} from '../api/endpoints';
import { useAuthStore } from './authStore';
import { isNoConnection } from './offlineCopy';

/**
 * Ops release 12 (v216.8): the site notebook, kept on the phone first.
 *
 * A site often has no signal (a plant room, a borehole at the bottom of a garden). Everything the technician writes,
 * photographs and records is kept on this phone the moment it is done, and goes to the office by itself when there is
 * signal — when the signal is back, when the app comes to the front, and every half-minute meanwhile. Nothing is lost
 * by closing the app.
 *
 * In this order, so the office never gets a version that points at something it does not have yet: what was removed,
 * the photos (each by its own id: sent twice, kept once), the video (in parts, so a weak signal loses one part, not the
 * clip), then what was sent to the office (once, by its event id), then the notebook as it is typed (with the revision it
 * was made from: a copy changed on another phone first is never overwritten without asking).
 */
export const MAX_PHOTOS = 30;
export const MAX_VIDEO_BYTES = 25 * 1024 * 1024;
export const VIDEO_PART = 1_500_000;
const VIDEO_KIND: Record<string, string> = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' };

export interface LocalDraft {
  draft: SurveyNotebook;
  /** The office's revision this copy was made from. */
  baseRev: number;
  dirty: boolean;
  changedAt: string;
  savedAt?: string;
  /** Saved from another phone first: what the office holds now. */
  conflict?: { draftRev: number; draft: SurveyNotebook };
  /** The office did not take it, in its words (cleared by the next change). */
  refused?: string;
  /** The office has it now: approved, blocked or cancelled. */
  closed?: string;
  /** A save sent from baseRev whose answer has not come back: sent again with the same id, so the office knows it has it. */
  saving?: { id: string; baseRev: number };
}
interface PhotoJob { surveyId: string; photoId: string; caption?: string; refused?: string }
interface VideoJob { surveyId: string; videoId: string; mime: string; size: number; chunks: number; sent: number[]; caption?: string; refused?: string }
interface SendJob { surveyId: string; eventId: string; draft: SurveyNotebook; at: string; refused?: string }
interface Removal { surveyId: string; kind: 'photo' | 'video'; id: string }
interface Box { drafts: Record<string, LocalDraft>; photos: PhotoJob[]; videos: VideoJob[]; sends: SendJob[]; removals: Removal[] }
const EMPTY: Box = { drafts: {}, photos: [], videos: [], sends: [], removals: [] };

const who = () => useAuthStore.getState().driver?.id ?? 'nobody';
const boxKey = () => `pf-surveys:${who()}`;
/** The box of whoever is signed in now (CO-7b Stage C round 2: a state read from another person's box is not claimed). */
export const surveyBoxKey = boxKey;
const photoKey = (id: string) => `pf-survey-photo:${id}`;
const videoKey = (id: string) => `pf-survey-video:${id}`;
const now = () => new Date().toISOString();
const uuid = () => crypto.randomUUID();
/** Waiting is not refusing: no signal, or the office's server asleep or busy. */
const later = (err: unknown) => isNoConnection(err) || (err instanceof ApiError && (err.status >= 500 || err.status === 429 || err.status === 401));
const words = (err: unknown) => (err instanceof ApiError ? err.message : 'The office did not take it.');

export const partsFor = (size: number) => Math.max(1, Math.ceil(size / VIDEO_PART));
/** A clip's kind from the phone's word for it, else its name (some phones give none). */
export function videoKind(file: { type?: string; name?: string }): string | null {
  const t = (file.type ?? '').toLowerCase().split(';')[0]!.trim();
  if (Object.values(VIDEO_KIND).includes(t)) return t;
  const ext = /\.([a-z0-9]+)$/i.exec(file.name ?? '')?.[1]?.toLowerCase();
  return ext ? VIDEO_KIND[ext] ?? null : null;
}

function b64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result).split(',')[1] ?? '');
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(blob);
  });
}

interface State {
  box: Box;
  loaded: boolean;
  /** CO-7b Stage C (M4): whose box is loaded (a phone shared by two people: never one's work under the other's key). */
  loadedKey: string | null;
  syncing: boolean;
  /** What happened last, per evaluation (Sent to the office: version 2). */
  said: Record<string, string>;
  /** The video going up, per evaluation (3 of 12). */
  progress: Record<string, string>;
  load: () => Promise<void>;
  /** The office's copy, as the phone last read it: taken unless this phone holds changes of its own. */
  adopt: (surveyId: string, server: { draft: SurveyNotebook; draftRev: number; editable: boolean; statusWords: string }) => void;
  edit: (surveyId: string, draft: SurveyNotebook) => void;
  keepMine: (surveyId: string) => void;
  takeTheirs: (surveyId: string) => void;
  /** CO-7b: a photo kept with what it shows, where, the finding, when taken (now, unless given). */
  addPhoto: (surveyId: string, dataUrl: string, size?: { w: number; h: number } | null,
    meta?: { label?: PhotoLabel | null; place?: string; findingId?: string; takenAt?: string }) => Promise<string | null>;
  removePhoto: (surveyId: string, photoId: string, onServer: boolean) => void;
  addVideo: (surveyId: string, file: Blob, mime: string) => Promise<string>;
  removeVideo: (surveyId: string, videoId: string, onServer: boolean) => void;
  send: (surveyId: string) => Promise<'sent' | 'kept' | 'refused'>;
  cancelSend: (surveyId: string) => void;
  retry: (surveyId: string) => void;
  flush: () => Promise<void>;
  forget: (surveyId: string) => Promise<void>;
  photoData: (surveyId: string, photoId: string) => Promise<string | null>;
}

let flushTimer: ReturnType<typeof setTimeout> | null = null;
const shown = new Map<string, string>();

export const useSurveys = create<State>((setState, getState) => {
  /* Written to the phone at once, every change: an app closed a moment after typing loses nothing. */
  const keep = (box: Box) => {
    setState({ box });
    /* Never before what the phone kept has been read back: that would write over it. */
    if (getState().loaded && getState().loadedKey === boxKey()) void set(boxKey(), box).catch(() => undefined);
  };
  const later2 = () => {
    if (flushTimer) clearTimeout(flushTimer);
    flushTimer = setTimeout(() => void getState().flush(), 2500);
  };
  const withDraft = (box: Box, id: string, patch: Partial<LocalDraft>): Box => {
    const d = box.drafts[id] ?? { draft: {}, baseRev: 0, dirty: false, changedAt: now() };
    return { ...box, drafts: { ...box.drafts, [id]: { ...d, ...patch } } };
  };

  return {
    box: EMPTY,
    loaded: false,
    loadedKey: null,
    syncing: false,
    said: {},
    progress: {},

    load: async () => {
      const key = boxKey();
      if (getState().loaded && getState().loadedKey === key) return;
      /* Another person signed in on this phone: their own box, never the last person's (M4). A box that cannot be read is
         not taken as empty (it would be written over): nothing is sent until it can be read. */
      try { setState({ box: { ...EMPTY, ...(((await get(key)) as Box | undefined) ?? {}) }, loaded: true, loadedKey: key }); }
      catch { setState({ box: EMPTY, loaded: false, loadedKey: null }); return; }
      /* What was kept from last time goes now, not at the next half-minute. */
      void getState().flush();
    },

    adopt: (id, server) => {
      const box = getState().box;
      const mine = box.drafts[id];
      if (!server.editable) { keep(withDraft(box, id, { closed: server.statusWords, ...(mine ? {} : { draft: server.draft, baseRev: server.draftRev }) })); return; }
      if (mine && (mine.dirty || mine.conflict) && !mine.closed) return;
      if (mine && !mine.closed && mine.baseRev > server.draftRev) return;
      keep(withDraft(box, id, { draft: server.draft, baseRev: server.draftRev, dirty: false, closed: undefined, conflict: undefined, saving: undefined }));
    },

    edit: (id, draft) => {
      keep(withDraft(getState().box, id, { draft, dirty: true, changedAt: now(), refused: undefined }));
      later2();
    },

    keepMine: (id) => {
      const d = getState().box.drafts[id];
      if (!d?.conflict) return;
      keep(withDraft(getState().box, id, { baseRev: d.conflict.draftRev, conflict: undefined, dirty: true }));
      void getState().flush();
    },
    takeTheirs: (id) => {
      const d = getState().box.drafts[id];
      if (!d?.conflict) return;
      keep(withDraft(getState().box, id, { draft: d.conflict.draft, baseRev: d.conflict.draftRev, conflict: undefined, dirty: false }));
    },

    addPhoto: async (id, dataUrl, size, meta) => {
      if ((getState().box.drafts[id]?.draft.photos?.length ?? 0) >= MAX_PHOTOS) return null;
      const photoId = uuid();
      try { await set(photoKey(photoId), dataUrl); } catch { /* shown from memory until sent */ }
      shown.set(photoId, dataUrl);
      /* Stage C: the box as it is now (a send may have answered while the photo was being kept). */
      const box = getState().box;
      const d = box.drafts[id];
      if ((d?.draft.photos?.length ?? 0) >= MAX_PHOTOS) return null;
      const draft = { ...(d?.draft ?? {}), photos: [...(d?.draft.photos ?? []), { id: photoId, ...(size ? { w: size.w, h: size.h } : {}),
        takenAt: meta?.takenAt ?? new Date().toISOString(), ...(meta?.label ? { label: meta.label } : {}), ...(meta?.place ? { place: meta.place.slice(0, 120) } : {}),
        ...(meta?.findingId ? { findingId: meta.findingId } : {}) }] };
      keep({ ...withDraft(box, id, { draft, dirty: true, changedAt: now(), refused: undefined }), photos: [...box.photos, { surveyId: id, photoId }] });
      later2();
      return photoId;
    },
    removePhoto: (id, photoId, onServer) => {
      const box = getState().box;
      const d = box.drafts[id];
      const was = d?.draft ?? {};
      /* A photo taken off is no longer under the layout either (SiteVision Phase 2). */
      const layout = was.layout && was.layout.background === photoId ? { ...was.layout, background: null } : was.layout;
      const draft = { ...was, photos: (was.photos ?? []).filter((p) => p.id !== photoId), ...(was.layout !== undefined ? { layout } : {}) };
      const waiting = box.photos.some((p) => p.photoId === photoId);
      keep({ ...withDraft(box, id, { draft, dirty: true, changedAt: now(), refused: undefined }),
        photos: box.photos.filter((p) => p.photoId !== photoId),
        removals: onServer && !waiting ? [...box.removals, { surveyId: id, kind: 'photo', id: photoId }] : box.removals });
      shown.delete(photoId);
      void del(photoKey(photoId)).catch(() => undefined);
      later2();
    },

    addVideo: async (id, file, mime) => {
      const box = getState().box;
      const videoId = uuid();
      await set(videoKey(videoId), file);
      const d = box.drafts[id];
      const draft = { ...(d?.draft ?? {}), video: { id: videoId } };
      keep({ ...withDraft(box, id, { draft, dirty: true, changedAt: now(), refused: undefined }),
        videos: [...box.videos.filter((v) => v.surveyId !== id), { surveyId: id, videoId, mime, size: file.size, chunks: partsFor(file.size), sent: [] }] });
      later2();
      return videoId;
    },
    removeVideo: (id, videoId, onServer) => {
      const box = getState().box;
      const d = box.drafts[id];
      const draft = { ...(d?.draft ?? {}), video: null };
      const waiting = box.videos.find((v) => v.videoId === videoId);
      keep({ ...withDraft(box, id, { draft, dirty: true, changedAt: now(), refused: undefined }),
        videos: box.videos.filter((v) => v.videoId !== videoId),
        removals: onServer || (waiting && waiting.sent.length) ? [...box.removals, { surveyId: id, kind: 'video', id: videoId }] : box.removals });
      void del(videoKey(videoId)).catch(() => undefined);
      later2();
    },

    send: async (id) => {
      const box = getState().box;
      const d = box.drafts[id];
      if (!d) return 'refused';
      const job: SendJob = { surveyId: id, eventId: uuid(), draft: d.draft, at: now() };
      keep({ ...withDraft(box, id, { refused: undefined }), sends: [...box.sends.filter((s) => s.surveyId !== id), job] });
      await getState().flush();
      const after = getState().box.sends.find((s) => s.surveyId === id);
      return !after ? 'sent' : after.refused ? 'refused' : 'kept';
    },
    cancelSend: (id) => keep({ ...getState().box, sends: getState().box.sends.filter((s) => s.surveyId !== id) }),
    retry: (id) => {
      const b = getState().box;
      keep({ ...b, photos: b.photos.map((p) => (p.surveyId === id ? { ...p, refused: undefined } : p)),
        videos: b.videos.map((v) => (v.surveyId === id ? { ...v, refused: undefined } : v)),
        sends: b.sends.map((s) => (s.surveyId === id ? { ...s, refused: undefined } : s)) });
      void getState().flush();
    },

    flush: async () => {
      if (getState().syncing || !getState().loaded || getState().loadedKey !== boxKey() || useAuthStore.getState().viewing) return;
      setState({ syncing: true });
      /* CO-7b Stage C round 2 (L5): another person signed in while this ran — nothing more of the first person's answers
         is written into the second person's box (the rest goes when the first is back). */
      const startKey = getState().loadedKey;
      /* Round 2 (L1): the moment another person signs in (their key), not only once their box is read. */
      const stale = () => getState().loadedKey !== startKey || boxKey() !== startKey;
      const patchBox = (f: (b: Box) => Box) => { if (!stale()) keep(f(getState().box)); };
      try {
        /* 1. What was taken out after it reached the office. */
        for (const r of [...getState().box.removals]) {
          if (stale()) return;
          try { await (r.kind === 'photo' ? removeSurveyPhoto(r.surveyId, r.id) : removeSurveyVideo(r.surveyId, r.id)); }
          catch (err) { if (later(err)) return; }
          patchBox((b) => ({ ...b, removals: b.removals.filter((x) => !(x.id === r.id && x.kind === r.kind)) }));
        }
        /* 2. The photos. */
        for (const p of getState().box.photos.filter((x) => !x.refused)) {
          if (stale()) return;
          const data = shown.get(p.photoId) ?? ((await get(photoKey(p.photoId)).catch(() => undefined)) as string | undefined);
          if (!data) { patchBox((b) => ({ ...b, photos: b.photos.map((x) => (x.photoId === p.photoId ? { ...x, refused: 'This photo is no longer on the phone. Take it again.' } : x)) })); continue; }
          if (stale()) return;   /* round 3 (L6): never sent with the next person's sign-in */
          try {
            await sendSurveyPhoto(p.surveyId, p.photoId, data, p.caption);
            patchBox((b) => ({ ...b, photos: b.photos.filter((x) => x.photoId !== p.photoId) }));
          } catch (err) {
            if (later(err)) return;
            patchBox((b) => ({ ...b, photos: b.photos.map((x) => (x.photoId === p.photoId ? { ...x, refused: words(err) } : x)) }));
          }
        }
        /* 3. The video, part by part. */
        for (const v of getState().box.videos.filter((x) => !x.refused)) {
          if (stale()) return;
          const blob = (await get(videoKey(v.videoId)).catch(() => undefined)) as Blob | undefined;
          if (!blob) { patchBox((b) => ({ ...b, videos: b.videos.map((x) => (x.videoId === v.videoId ? { ...x, refused: 'The video is no longer on the phone. Record it again.' } : x)) })); continue; }
          let done = false;
          for (let idx = 0; idx < v.chunks; idx++) {
            const cur = getState().box.videos.find((x) => x.videoId === v.videoId);
            if (!cur) break;
            if (cur.sent.includes(idx)) continue;
            if (stale()) return;
            setState({ progress: { ...getState().progress, [v.surveyId]: `${cur.sent.length + 1} of ${v.chunks}` } });
            try {
              const data = await b64(blob.slice(idx * VIDEO_PART, Math.min(blob.size, (idx + 1) * VIDEO_PART)));
              if (stale()) return;
              const r = await sendSurveyVideoPart(v.surveyId, v.videoId, { mime: v.mime, size: v.size, chunks: v.chunks, idx, data, caption: v.caption ?? null });
              patchBox((b) => ({ ...b, videos: b.videos.map((x) => (x.videoId === v.videoId ? { ...x, sent: [...new Set([...x.sent, idx])] } : x)) }));
              if (r.complete) done = true;
            } catch (err) {
              if (later(err)) { setState({ progress: { ...getState().progress, [v.surveyId]: '' } }); return; }
              patchBox((b) => ({ ...b, videos: b.videos.map((x) => (x.videoId === v.videoId ? { ...x, refused: words(err) } : x)) }));
              break;
            }
          }
          setState({ progress: { ...getState().progress, [v.surveyId]: '' } });
          if (done || (getState().box.videos.find((x) => x.videoId === v.videoId)?.sent.length ?? 0) >= v.chunks) {
            if (stale()) return;
            patchBox((b) => ({ ...b, videos: b.videos.filter((x) => x.videoId !== v.videoId) }));
            void del(videoKey(v.videoId)).catch(() => undefined);
          }
        }
        /* 4. What was sent to the office, once its photos and video are there. */
        for (const s of getState().box.sends.filter((x) => !x.refused)) {
          if (stale()) return;
          const b0 = getState().box;
          const waiting = b0.photos.some((p) => p.surveyId === s.surveyId && !p.refused) || b0.videos.some((v) => v.surveyId === s.surveyId && !v.refused);
          if (waiting) continue;
          if (stale()) return;
          try {
            const r = await submitSurvey(s.surveyId, s.eventId, s.draft);
            patchBox((b) => {
              const d = b.drafts[s.surveyId];
              const newer = d && d.changedAt > s.at;
              return { ...withDraft(b, s.surveyId, { baseRev: r.draftRev ?? (d?.baseRev ?? 0) + 1, dirty: !!newer, savedAt: now(), refused: undefined }),
                sends: b.sends.filter((x) => x.surveyId !== s.surveyId) };
            });
            setState({ said: { ...getState().said, [s.surveyId]: r.repeat ? 'The office already had this.' : `Sent to the office: version ${r.version}.` } });
          } catch (err) {
            if (later(err)) return;
            const code = err instanceof ApiError ? err.code : undefined;
            if ((code === 'photos_waiting' || code === 'video_waiting') && (getState().box.photos.some((p) => p.surveyId === s.surveyId) || getState().box.videos.some((v) => v.surveyId === s.surveyId))) continue;
            patchBox((b) => ({ ...b, sends: b.sends.map((x) => (x.surveyId === s.surveyId ? { ...x, refused: words(err) } : x)) }));
          }
        }
        /* 5. The notebook as it is typed. */
        for (const [id, d] of Object.entries(getState().box.drafts)) {
          if (stale()) return;
          if (!d.dirty || d.conflict || d.refused || d.closed || getState().box.sends.some((s) => s.surveyId === id)) continue;
          const started = d.changedAt;
          const saveId = d.saving && d.saving.baseRev === d.baseRev ? d.saving.id : uuid();
          /* The id is on the phone before the save leaves it: an app closed while the save is on its way sends the same id again. */
          if (d.saving?.id !== saveId) {
            if (stale()) return;
            const next = withDraft(getState().box, id, { saving: { id: saveId, baseRev: d.baseRev } });
            setState({ box: next });
            await set(startKey!, next).catch(() => undefined);
          }
          if (stale()) return;
          try {
            const r = await saveSurveyDraft(id, d.baseRev, d.draft, saveId);
            /* A repeat: the office had the earlier copy of this save; what changed since goes in the next one. */
            patchBox((b) => withDraft(b, id, { baseRev: r.draftRev, dirty: r.repeat ? true : (b.drafts[id]?.changedAt ?? '') > started, savedAt: now(), saving: undefined }));
            if (r.repeat) later2();
          } catch (err) {
            if (later(err)) return;
            patchBox((b) => withDraft(b, id, { saving: undefined }));
            const e = err as ApiError;
            if (e.status === 409 && e.code === 'stale') {
              const detail = e.detail as { draftRev?: number; draft?: SurveyNotebook } | undefined;
              patchBox((b) => withDraft(b, id, { conflict: { draftRev: detail?.draftRev ?? d.baseRev, draft: detail?.draft ?? {} } }));
            } else if (e.status === 409 && e.code === 'closed') patchBox((b) => withDraft(b, id, { closed: e.message }));
            else patchBox((b) => withDraft(b, id, { refused: words(err) }));
          }
        }
      } finally {
        setState({ syncing: false });
      }
    },

    forget: async (id) => {
      const b = getState().box;
      for (const p of b.drafts[id]?.draft.photos ?? []) { shown.delete(p.id); await del(photoKey(p.id)).catch(() => undefined); }
      const { [id]: _gone, ...rest } = b.drafts;
      keep({ ...b, drafts: rest });
    },

    photoData: async (id, photoId) => {
      const mem = shown.get(photoId);
      if (mem) return mem;
      const kept = (await get(photoKey(photoId)).catch(() => undefined)) as string | undefined;
      if (kept) { shown.set(photoId, kept); return kept; }
      try {
        const r = await getSurveyPhoto(id, photoId);
        shown.set(photoId, r.photo);
        void set(photoKey(photoId), r.photo).catch(() => undefined);
        return r.photo;
      } catch { return null; }
    }
  };
});

/** What this phone still holds for an evaluation, in words for its screen. */
export function waitingWords(box: Box, id: string): { count: number; refused: string | null } {
  const photos = box.photos.filter((p) => p.surveyId === id);
  const videos = box.videos.filter((v) => v.surveyId === id);
  const sends = box.sends.filter((s) => s.surveyId === id);
  const d = box.drafts[id];
  const refused = [...photos, ...videos, ...sends].find((x) => x.refused)?.refused ?? d?.refused ?? null;
  return { count: photos.length + videos.length + sends.length + (d?.dirty ? 1 : 0), refused };
}

if (typeof window !== 'undefined') {
  /* The app put away or closed: the notebook written once more, as it stands. */
  window.addEventListener('pagehide', () => { const s = useSurveys.getState(); if (s.loaded && s.loadedKey === boxKey()) void set(boxKey(), s.box).catch(() => undefined); });
  const again = () => { const s = useSurveys.getState(); if (s.loaded) void s.flush(); };
  window.addEventListener('online', again);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') again(); });
  setInterval(again, 30_000);
}

/**
 * V10.1 CO-7b: the notebooks' own waiting work (photos, saves, a video) sent by itself for a technician, wherever they are
 * in the app — read back from the phone at sign-in, then on the signal coming back, the app to the front, and every half
 * minute while anything waits. Before, it went only while a notebook screen was open (a finding's photo taken on the job
 * card waited until then).
 */
export function startSurveySyncListener(everyMs = 30_000): () => void {
  const go = () => { void useSurveys.getState().load().then(() => useSurveys.getState().flush()); };
  const waiting = () => { const b = useSurveys.getState().box; return b.photos.some((p) => !p.refused) || b.videos.length > 0 || b.sends.length > 0 || b.removals.length > 0
    || Object.values(b.drafts).some((d) => d.dirty && !d.closed); };
  const onVisible = () => { if (document.visibilityState === 'visible') go(); };
  window.addEventListener('online', go);
  document.addEventListener('visibilitychange', onVisible);
  const timer = setInterval(() => { if (waiting()) go(); }, everyMs);
  go();
  return () => {
    window.removeEventListener('online', go);
    document.removeEventListener('visibilitychange', onVisible);
    clearInterval(timer);
  };
}
