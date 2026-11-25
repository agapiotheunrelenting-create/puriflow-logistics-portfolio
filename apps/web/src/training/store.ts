/* Tutorials & training: who has done what (v97).

   Progress is each person's own. The server keeps a row per person per
   tutorial; a copy stays on the phone under the person's id, so a tour
   carries on where it stopped without signal, and a row saved offline is
   sent the next time the app reads the server. */
import { create } from 'zustand';
import {
  getTrainingProgress,
  getTrainingQuizzes,
  saveTrainingProgress,
  type TrainingQuestion
} from '../api/endpoints';
import { trainingNext, type ProgressRow, type ProgressRows } from './logic';
import type { Tutorial } from './content';

const key = (id: string) => `puriflow:training:${id}`;
function readLocal(id: string): ProgressRows {
  try { return JSON.parse(localStorage.getItem(key(id)) || '{}') || {}; } catch { return {}; }
}
function writeLocal(id: string, rows: ProgressRows) {
  try { localStorage.setItem(key(id), JSON.stringify(rows)); } catch { /* private window */ }
}
/* Rows saved on the phone but not yet on the server (no signal at the time). */
const pendingKey = (id: string) => `puriflow:training:pending:${id}`;
function readPending(id: string): string[] {
  try { return JSON.parse(localStorage.getItem(pendingKey(id)) || '[]') || []; } catch { return []; }
}
function writePending(id: string, topics: string[]) {
  try { localStorage.setItem(pendingKey(id), JSON.stringify([...new Set(topics)])); } catch { /* private window */ }
}

/* An automated browser sees no welcome and no droplet unless a suite asks
   (localStorage puriflow:training = "on"), as in Puriflow Ops: a tour must
   not stand between a test and the button it presses. */
export function trainingUiWanted(): boolean {
  try {
    const pref = localStorage.getItem('puriflow:training');
    if (pref === 'off') return false;
    if (pref === 'on') return true;
    return !(typeof navigator !== 'undefined' && navigator.webdriver);
  } catch {
    return true;
  }
}

export interface Tour { tutorialId: string; index: number; reading: boolean }

interface TrainingState {
  driverId: string | null;
  rows: ProgressRows;
  loaded: boolean;
  quizzes: Record<string, TrainingQuestion[]>;
  tour: Tour | null;
  welcomeSeen: boolean;
  /** v140: the undertaking is being signed in this visit — until progress is read, the welcome's backdrop covers the app. */
  afterFirstUse: boolean;
  markFirstUse: () => void;
  /** v98: Help me, the panel at the right. */
  helpOpen: boolean;
  setHelp: (open: boolean) => void;
  load: (driverId: string | null) => Promise<void>;
  loadQuizzes: () => Promise<void>;
  save: (topic: string, action: 'start' | 'step' | 'finish' | 'skip', extra?: Partial<ProgressRow>) => void;
  start: (t: Tutorial, index?: number, reading?: boolean) => void;
  setIndex: (i: number) => void;
  close: () => void;
  finish: (t: Tutorial, score: number | null) => void;
  seeWelcome: () => void;
  flushPending: () => void;
}

async function push(driverId: string, topic: string, r: ProgressRow) {
  try {
    await saveTrainingProgress(topic, { status: r.status, step: r.step || 0, steps: r.steps || 0, score: r.score ?? null });
    writePending(driverId, readPending(driverId).filter((t) => t !== topic));
  } catch {
    writePending(driverId, [...readPending(driverId), topic]);
  }
}

export const useTrainingStore = create<TrainingState>((set, get) => ({
  driverId: null,
  rows: {},
  loaded: false,
  afterFirstUse: false,
  markFirstUse: () => set({ afterFirstUse: true }),
  quizzes: {},
  tour: null,
  welcomeSeen: false,
  helpOpen: false,
  setHelp: (open) => set({ helpOpen: open }),

  load: async (driverId) => {
    if (!driverId) { set({ driverId: null, rows: {}, loaded: false, tour: null, welcomeSeen: false, helpOpen: false }); return; }
    if (get().driverId === driverId && get().loaded) return;
    const local = readLocal(driverId);
    set({ driverId, rows: local, loaded: false, tour: null, welcomeSeen: false });
    try {
      const out = await getTrainingProgress();
      if (get().driverId !== driverId) return;
      const fromServer: ProgressRows = {};
      for (const r of out.progress) fromServer[r.topic] = { status: r.status, step: r.step, steps: r.steps, score: r.score, updatedAt: r.updatedAt, completedAt: r.completedAt };
      /* The server's copy wins, except a row this phone saved without signal: that one is sent now. */
      const pending = readPending(driverId);
      const merged: ProgressRows = { ...local, ...fromServer };
      for (const t of pending) if (local[t]) merged[t] = local[t]!;
      set({ rows: merged, loaded: true });
      writeLocal(driverId, merged);
      for (const t of pending) if (merged[t]) void push(driverId, t, merged[t]!);
    } catch {
      /* No signal: the phone's own copy stands. */
      if (get().driverId === driverId) set({ loaded: true });
    }
    void get().loadQuizzes();
  },

  loadQuizzes: async () => {
    try { set({ quizzes: (await getTrainingQuizzes()).quizzes || {} }); } catch { /* the app's own questions */ }
  },

  save: (topic, action, extra = {}) => {
    const { driverId, rows } = get();
    if (!driverId) return;
    const row = trainingNext(rows[topic], action, extra);
    const next = { ...rows, [topic]: row };
    set({ rows: next });
    writeLocal(driverId, next);
    void push(driverId, topic, row);
  },

  start: (t, index = 0, reading = false) => {
    if (!reading) get().save(t.id, 'start', { steps: t.steps.length, step: index });
    /* The tour takes the panel's place. */
    set({ tour: { tutorialId: t.id, index, reading }, helpOpen: false });
  },
  setIndex: (i) => {
    const tour = get().tour;
    if (!tour) return;
    set({ tour: { ...tour, index: i } });
    if (!tour.reading) get().save(tour.tutorialId, 'step', { step: i });
  },
  close: () => {
    const tour = get().tour;
    if (tour && !tour.reading) get().save(tour.tutorialId, 'skip');
    set({ tour: null });
  },
  finish: (t, score) => {
    const tour = get().tour;
    if (tour && !tour.reading) get().save(t.id, 'finish', { step: t.steps.length, steps: t.steps.length, ...(score === null ? {} : { score }) });
    set({ tour: null });
  },
  seeWelcome: () => set({ welcomeSeen: true }),
  /* Signal back: send what was saved on the phone while there was none. */
  flushPending: () => {
    const { driverId, rows } = get();
    if (!driverId) return;
    for (const t of readPending(driverId)) if (rows[t]) void push(driverId, t, rows[t]!);
  }
}));
