import crypto from 'node:crypto';

const REPLAY_WINDOW_MS = 5 * 60 * 1000;

export function verifyWebhookSignature(rawBody: Buffer, timestampHeader: string | undefined, signatureHeader: string | undefined): { ok: boolean; error?: string } {
  const secret = process.env.WEBHOOK_SIGNING_SECRET;
  if (!secret) return { ok: false, error: 'Webhook signing secret is not configured on the server.' };
  if (!timestampHeader || !signatureHeader) return { ok: false, error: 'Missing signature headers.' };

  const timestamp = Number(timestampHeader);
  if (!Number.isFinite(timestamp) || Math.abs(Date.now() - timestamp) > REPLAY_WINDOW_MS) {
    return { ok: false, error: 'Request timestamp is outside the replay window.' };
  }

  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${timestampHeader}.${rawBody.toString('utf8')}`)
    .digest('hex');
  const provided = signatureHeader.replace(/^sha256=/, '');
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(provided, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, error: 'Signature mismatch.' };
  }
  return { ok: true };
}
