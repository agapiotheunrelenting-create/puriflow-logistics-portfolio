import type { NextFunction, Request, Response } from 'express';

/**
 * v161 (Ops' OWASP review) — a file is what it says it is, as in Puriflow Ops (api/src/http/fileCheck.ts there).
 *
 * Signatures, proof-of-delivery photos and fuel slips come in as data URLs. A route checked the label
 * ("data:image/png"), which the sender writes; this checks the first bytes against it, once, for every request,
 * wherever in the body the file sits.
 */
const MAGIC: Record<string, (b: Buffer) => boolean> = {
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/png': (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/webp': (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
  'application/pdf': (b) => b.subarray(0, 1024).includes('%PDF-')
};
const DATA_URL = /^data:([a-z]+\/[a-z0-9.+-]+);base64,/i;

export function fileIsWhatItSays(dataUrl: string): boolean {
  const m = DATA_URL.exec(dataUrl);
  if (!m) return true;
  const check = MAGIC[m[1]!.toLowerCase()];
  if (!check) return true;
  return check(Buffer.from(dataUrl.slice(m[0].length, m[0].length + 2048), 'base64'));
}

function anyWrong(v: unknown, depth = 0): boolean {
  if (depth > 6 || v === null || v === undefined) return false;
  if (typeof v === 'string') return v.startsWith('data:') && !fileIsWhatItSays(v);
  if (Array.isArray(v)) return v.some((x) => anyWrong(x, depth + 1));
  if (typeof v === 'object') return Object.values(v as Record<string, unknown>).some((x) => anyWrong(x, depth + 1));
  return false;
}

export function checkFiles(req: Request, res: Response, next: NextFunction) {
  if (req.body && typeof req.body === 'object' && anyWrong(req.body)) {
    return res.status(400).json({ error: 'That file is not a real photo or PDF. Take the photo again.', code: 'invalid_file' });
  }
  next();
}

/** The headers every answer carries: nothing this server sends is meant to be framed, sniffed or run as a page. */
export function securityHeaders(req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  /* The one page it shows (the front door) has its own small <style>; nothing else runs. */
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
}
