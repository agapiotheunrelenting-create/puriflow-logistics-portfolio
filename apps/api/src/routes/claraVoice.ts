import { Router } from 'express';
import crypto from 'node:crypto';
import { CLARA_LIVE_LINES, claraLineHash } from '@puriflow/shared';
import { opsEventsUrl } from '../services/opsEvents.js';

/* ── Clara's new lines, in her voice (v114) ──────────────────────────
   GET /clara-voice/:key → audio/mpeg. Only the lines in CLARA_LIVE_LINES
   (packages/shared): the words are the app's, never the caller's. The
   audio is made by Puriflow Ops (signed request), which keeps it; this
   server keeps it too, so a phone's Play is answered at once after the
   first. No sign-in needed — the same public words as the app's own
   recordings — and the URL carries the words' fingerprint, so a changed
   line is fetched afresh while an unchanged one is kept by the phone. */
export const claraVoiceRouter = Router();

/* v144: the office may upload its own recording of a line in Settings → Clara's voice, with the words unchanged, so
   what is kept here is asked of the office again after an hour (the office answers at once from what it keeps). */
const KEEP_MS = 60 * 60_000;
const kept = new Map<string, { hash: string; audio: Buffer; mime: string; at: number }>();
const waiting = new Map<string, Promise<{ audio: Buffer; mime: string }>>();

function voiceUrl(): string | null {
  const ev = opsEventsUrl();
  if (!ev) return null;
  try { return new URL('voice', ev).toString(); } catch { return null; }
}

async function fromOps(key: string, text: string): Promise<{ audio: Buffer; mime: string }> {
  const url = voiceUrl();
  const secret = process.env.OPS_CALLBACK_SIGNING_SECRET;
  if (!url || !secret) throw Object.assign(new Error('The office link is not set up yet.'), { status: 503 });
  const body = JSON.stringify({ key, text });
  const timestamp = String(Date.now());
  const signature = crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 45_000);
  try {
    const res = await fetch(url, { method: 'POST', body, signal: ctl.signal,
      headers: { 'Content-Type': 'application/json', Accept: 'audio/*', 'X-Puriflow-Timestamp': timestamp, 'X-Puriflow-Signature': `sha256=${signature}` } });
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('audio')) {
      const out = await res.json().catch(() => ({})) as { error?: { message?: string } | string };
      const why = typeof out.error === 'string' ? out.error : out.error?.message ?? `The office answered ${res.status}.`;
      throw Object.assign(new Error(why), { status: res.status === 429 ? 429 : 503 });
    }
    const mime = (res.headers.get('content-type') ?? 'audio/mpeg').split(';')[0]!.trim();
    return { audio: Buffer.from(await res.arrayBuffer()), mime };
  } finally { clearTimeout(t); }
}

claraVoiceRouter.get('/:key', async (req, res) => {
  const line = CLARA_LIVE_LINES.find((l) => l.key === String(req.params.key));
  if (!line) return res.status(404).json({ error: 'Clara has no line by that name.' });
  const hash = claraLineHash(line.text);
  let have = kept.get(line.key);
  if (!have || have.hash !== hash || Date.now() - have.at > KEEP_MS) {
    try {
      /* One request to the office per line, however many phones press Play at once. */
      let p = waiting.get(line.key);
      if (!p) { p = fromOps(line.key, line.text); waiting.set(line.key, p); }
      const got = await p.finally(() => waiting.delete(line.key));
      have = { hash, audio: got.audio, mime: got.mime, at: Date.now() };
      kept.set(line.key, have);
    } catch (e) {
      const err = e as Error & { status?: number };
      return res.status(err.status ?? 503).json({ error: `Clara could not be played just now: ${err.message}` });
    }
  }
  res.set('Content-Type', have.mime).set('Cache-Control', 'public, max-age=3600').send(have.audio);
});
