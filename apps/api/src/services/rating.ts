import crypto from 'node:crypto';

/**
 * v143 (the owner, 20 October: "Three faces, every delivery"): the link at the foot of a delivery note, where the
 * customer says Good, OK or Poor. The page is the office's (Puriflow Ops keeps the ratings and opens a Follow-Up for
 * a Poor one); this only writes the address. The order's number travels with a signature made with the secret both
 * servers already share for callbacks, so a link cannot be made for someone else's delivery, and it says nothing of
 * the customer. No office address or no secret: no link.
 */
export function ratingToken(reference: string, secret: string): string {
  const mac = crypto.createHmac('sha256', secret).update(`rate:${reference}`).digest('base64url').slice(0, 22);
  return `${reference}.${mac}`;
}

export function ratingUrl(reference: string | null | undefined): string | null {
  const ref = reference?.trim();
  const secret = process.env.OPS_CALLBACK_SIGNING_SECRET?.trim();
  const callback = process.env.OPS_FULFILLMENT_WEBHOOK_URL?.trim();
  if (!ref || !secret || !callback || !/^[A-Za-z0-9-]{1,60}$/.test(ref)) return null;
  try {
    return `${new URL(callback).origin}/rate/${encodeURIComponent(ratingToken(ref, secret))}`;
  } catch {
    return null;
  }
}
