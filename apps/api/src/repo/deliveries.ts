import type { PoolClient } from 'pg';
import type { Delivery } from '@puriflow/shared';
import { pool } from '../db/pool.js';

interface DeliveryRow {
  id: string;
  order_id: string;
  driver_id: string;
  driver_id_number: string;
  vehicle_registration: string;
  completed_at: string;
  bottles_opening: number;
  bottles_delivered: number;
  bottles_collected: number;
  bottles_closing: number;
  signee_name: string;
  customer_signature: string;
  driver_signature: string;
  photo: string | null;
  notes: string;
  lat: string | null;
  lng: string | null;
  accuracy_m: string | null;
  email_sent_to: string | null;
  email_sent_at: string | null;
  dispenser_serviced: boolean | null;
  payment_amount: string | null;
  payment_method: string | null;
  payment_reference: string | null;
  payment_receipt: string | null;
  payment_receipt_emailed: boolean | null;
  faulty_dispenser?: { fault: string; swapped: boolean } | null;
}

function rowToDelivery(r: DeliveryRow): Delivery {
  return {
    id: r.id,
    orderId: r.order_id,
    driverId: r.driver_id,
    driverIdNumber: r.driver_id_number,
    vehicleRegistration: r.vehicle_registration,
    completedAt: r.completed_at,
    bottlesOpening: r.bottles_opening,
    bottlesDelivered: r.bottles_delivered,
    bottlesCollected: r.bottles_collected,
    bottlesClosing: r.bottles_closing,
    signeeName: r.signee_name,
    customerSignature: r.customer_signature,
    driverSignature: r.driver_signature,
    photo: r.photo,
    notes: r.notes,
    lat: r.lat === null ? null : Number(r.lat),
    lng: r.lng === null ? null : Number(r.lng),
    accuracyM: r.accuracy_m === null ? null : Number(r.accuracy_m),
    emailSentTo: r.email_sent_to,
    emailSentAt: r.email_sent_at,
    dispenserServiced: r.dispenser_serviced ?? null,
    payment: r.payment_amount !== null && r.payment_amount !== undefined && Number(r.payment_amount) > 0
      ? { amount: Number(r.payment_amount), method: r.payment_method ?? 'Cash', reference: r.payment_reference ?? null,
          receipt: r.payment_receipt ?? null, receiptEmailed: r.payment_receipt_emailed === true }
      : null,
    faultyDispenser: r.faulty_dispenser ?? null
  };
}

const SELECT = `select id, order_id, driver_id, driver_id_number, vehicle_registration, completed_at, bottles_opening,
  bottles_delivered, bottles_collected, bottles_closing, signee_name, customer_signature, driver_signature, photo,
  notes, lat, lng, accuracy_m, email_sent_to, email_sent_at, dispenser_serviced, payment_amount, payment_method,
  payment_reference, payment_receipt, payment_receipt_emailed, faulty_dispenser from deliveries`;

export async function getDeliveryByOrder(orderId: string): Promise<Delivery | null> {
  const { rows } = await pool.query<DeliveryRow>(`${SELECT} where order_id = $1`, [orderId]);
  return rows[0] ? rowToDelivery(rows[0]) : null;
}

export async function getDelivery(id: string): Promise<Delivery | null> {
  const { rows } = await pool.query<DeliveryRow>(`${SELECT} where id = $1`, [id]);
  return rows[0] ? rowToDelivery(rows[0]) : null;
}

export interface NewDelivery {
  orderId: string;
  driverId: string;
  driverIdNumber: string;
  vehicleRegistration: string | null;
  bottlesOpening: number;
  bottlesDelivered: number;
  bottlesCollected: number;
  bottlesClosing: number;
  signeeName: string;
  customerSignature: string;
  driverSignature: string;
  photo: string | null;
  notes: string;
  lat: number | null;
  lng: number | null;
  accuracyM: number | null;
  dispenserServiced?: boolean | null;
  payment?: { amount: number; method: string; reference: string | null; receipt?: string | null; receiptEmailed?: boolean } | null;
  /** Ops v148: a faulty dispenser collected on a rental stop, for the workshop. */
  faultyDispenser?: { fault: string; swapped: boolean } | null;
}

export async function insertDelivery(d: NewDelivery, client: PoolClient): Promise<Delivery> {
  const { rows } = await client.query<DeliveryRow>(
    `insert into deliveries (order_id, driver_id, driver_id_number, vehicle_registration, bottles_opening,
      bottles_delivered, bottles_collected, bottles_closing, signee_name, customer_signature, driver_signature,
      photo, notes, lat, lng, accuracy_m, dispenser_serviced, payment_amount, payment_method, payment_reference,
      payment_receipt, payment_receipt_emailed, faulty_dispenser)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23::jsonb)
     returning id, order_id, driver_id, driver_id_number, vehicle_registration, completed_at, bottles_opening,
       bottles_delivered, bottles_collected, bottles_closing, signee_name, customer_signature, driver_signature,
       photo, notes, lat, lng, accuracy_m, email_sent_to, email_sent_at, dispenser_serviced, payment_amount,
       payment_method, payment_reference, payment_receipt, payment_receipt_emailed, faulty_dispenser`,
    [
      d.orderId,
      d.driverId,
      d.driverIdNumber,
      d.vehicleRegistration,
      d.bottlesOpening,
      d.bottlesDelivered,
      d.bottlesCollected,
      d.bottlesClosing,
      d.signeeName,
      d.customerSignature,
      d.driverSignature,
      d.photo,
      d.notes,
      d.lat,
      d.lng,
      d.accuracyM,
      d.dispenserServiced ?? null,
      d.payment && d.payment.amount > 0 ? d.payment.amount.toFixed(2) : null,
      d.payment && d.payment.amount > 0 ? d.payment.method : null,
      d.payment && d.payment.amount > 0 ? d.payment.reference : null,
      d.payment && d.payment.amount > 0 ? d.payment.receipt ?? null : null,
      d.payment && d.payment.amount > 0 ? d.payment.receiptEmailed === true : false,
      d.faultyDispenser ? JSON.stringify(d.faultyDispenser) : null
    ]
  );
  const delivery = rowToDelivery(rows[0]);
  /* The images also go into delivery_media, as bytes rather than
     base64, so the reads that only want the numbers never drag them
     along. Written on the same transaction as the delivery: proof of
     delivery without the proof is not a record worth keeping. */
  await storeDeliveryMedia(delivery.id, d, client);
  return delivery;
}

/* "data:image/png;base64,AAAA" → the media type and the actual bytes.
   Shared with job cards, which store signatures the same way. */
export function decodeDataUrl(value: string | null | undefined): { contentType: string; bytes: Buffer } | null {
  if (!value) return null;
  const match = /^data:([^;]+);base64,(.*)$/s.exec(value.trim());
  const contentType = match ? match[1] : 'image/png';
  const payload = match ? match[2] : value.trim();
  if (!payload) return null;
  try {
    const bytes = Buffer.from(payload, 'base64');
    return bytes.length ? { contentType, bytes } : null;
  } catch {
    return null;
  }
}

async function storeDeliveryMedia(deliveryId: string, d: NewDelivery, client: PoolClient): Promise<void> {
  const items: [string, string | null][] = [
    ['customer-signature', d.customerSignature],
    ['driver-signature', d.driverSignature],
    ['photo', d.photo]
  ];
  for (const [kind, value] of items) {
    const decoded = decodeDataUrl(value);
    if (!decoded) continue;
    await client.query(
      `insert into delivery_media (delivery_id, kind, content_type, bytes, byte_size)
       values ($1, $2, $3, $4, $5)
       on conflict (delivery_id, kind) do nothing`,
      [deliveryId, kind, decoded.contentType, decoded.bytes, decoded.bytes.length]
    );
  }
}

/**
 * One image, served as an image rather than as a string inside JSON.
 *
 * A signature embedded in a JSON response is decoded by the client on
 * every render and cannot be cached by anything. As its own response
 * with a real content type it is cached by the browser, and because a
 * delivery record is immutable the cache can be told to keep it
 * indefinitely.
 */
export async function getDeliveryMedia(
  deliveryId: string,
  kind: string
): Promise<{ contentType: string; bytes: Buffer } | null> {
  const { rows } = await pool.query<{ content_type: string; bytes: Buffer }>(
    `select content_type, bytes from delivery_media where delivery_id = $1 and kind = $2`,
    [deliveryId, kind]
  );
  return rows[0] ? { contentType: rows[0].content_type, bytes: rows[0].bytes } : null;
}

/** The same, for a technician's closed job card. */
export async function getJobCardMedia(
  jobCardId: string,
  kind: string
): Promise<{ contentType: string; bytes: Buffer } | null> {
  const { rows } = await pool.query<{ content_type: string; bytes: Buffer }>(
    `select content_type, bytes from delivery_media where job_card_id = $1 and kind = $2`,
    [jobCardId, kind]
  );
  return rows[0] ? { contentType: rows[0].content_type, bytes: rows[0].bytes } : null;
}

/**
 * Stores one signature or photo against a job card.
 *
 * Job cards were missed when the delivery images moved off the row —
 * the migration and the dual write both covered deliveries only, so a
 * technician's signature was still going into job_cards as base64
 * text. Same table, same reasons.
 */
export async function storeJobCardMedia(
  jobCardId: string,
  items: [string, string | null][],
  client: PoolClient
): Promise<void> {
  for (const [kind, value] of items) {
    const decoded = decodeDataUrl(value);
    if (!decoded) continue;
    await client.query(
      `insert into delivery_media (job_card_id, kind, content_type, bytes, byte_size)
       values ($1, $2, $3, $4, $5)
       on conflict (job_card_id, kind) where job_card_id is not null do nothing`,
      [jobCardId, kind, decoded.contentType, decoded.bytes, decoded.bytes.length]
    );
  }
}

export async function markEmailSent(deliveryId: string, address: string): Promise<void> {
  await pool.query(`update deliveries set email_sent_to = $2, email_sent_at = now() where id = $1`, [deliveryId, address]);
}
