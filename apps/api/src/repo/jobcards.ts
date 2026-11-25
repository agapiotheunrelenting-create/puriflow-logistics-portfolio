import type { PoolClient } from 'pg';
import type { CalloutRecord, CalloutReport, DispenserAnswer, JobCard, JobCardMaterial, JobCardStatus } from '@puriflow/shared';
import { pool } from '../db/pool.js';
import { storeJobCardMedia } from './deliveries.js';

interface JobCardRow {
  id: string;
  job_card_no: string;
  order_id: string;
  technician_id: string;
  technician_name: string;
  vehicle_registration: string | null;
  status: JobCardStatus;
  check_in_at: string | null;
  check_out_at: string | null;
  total_hours: string | null;
  materials: JobCardMaterial[];
  parts_done: string[] | null;
  job_notes: string;
  signee_name: string | null;
  customer_signature: string | null;
  technician_signature: string | null;
  progress_email_sent_to: string | null;
  progress_email_sent_at: string | null;
  progress_saved_at: string | null;
  closed_at: string | null;
  dispenser_answers: DispenserAnswer[] | null;
  told_of_fail: boolean | null;
  callout_record: CalloutRecord | null;
  callout_report: CalloutReport | null;
}

const SELECT = `select jc.id, jc.job_card_no, jc.order_id, jc.technician_id, d.name as technician_name, jc.vehicle_registration,
  jc.status, jc.check_in_at, jc.check_out_at, jc.total_hours, jc.materials, jc.parts_done, jc.job_notes, jc.signee_name,
  jc.customer_signature, jc.technician_signature, jc.progress_email_sent_to, jc.progress_email_sent_at, jc.progress_saved_at, jc.closed_at,
  jc.dispenser_answers, jc.told_of_fail, jc.callout_record, jc.callout_report
  from job_cards jc join drivers d on d.id = jc.technician_id`;

function rowToJobCard(r: JobCardRow): JobCard {
  return {
    id: r.id,
    jobCardNo: r.job_card_no,
    orderId: r.order_id,
    technicianId: r.technician_id,
    technicianName: r.technician_name,
    vehicleRegistration: r.vehicle_registration,
    status: r.status,
    checkInAt: r.check_in_at,
    checkOutAt: r.check_out_at,
    totalHours: r.total_hours === null ? null : Number(r.total_hours),
    materials: r.materials ?? [],
    partsDone: r.parts_done ?? [],
    jobNotes: r.job_notes,
    signeeName: r.signee_name,
    customerSignature: r.customer_signature,
    technicianSignature: r.technician_signature,
    progressEmailSentTo: r.progress_email_sent_to,
    progressEmailSentAt: r.progress_email_sent_at,
    progressSavedAt: r.progress_saved_at,
    closedAt: r.closed_at,
    ...(r.dispenser_answers ? { dispenserAnswers: r.dispenser_answers } : {}),
    ...(r.told_of_fail !== null && r.told_of_fail !== undefined ? { toldOfFail: r.told_of_fail } : {}),
    ...(r.callout_record ? { calloutRecord: r.callout_record } : {}),
    ...(r.callout_report ? { calloutReport: r.callout_report } : {})
  };
}

export async function getJobCardByOrder(orderId: string, client?: PoolClient): Promise<JobCard | null> {
  const runner = client ?? pool;
  const { rows } = await runner.query<JobCardRow>(`${SELECT} where jc.order_id = $1`, [orderId]);
  return rows[0] ? rowToJobCard(rows[0]) : null;
}

export async function getJobCardById(id: string): Promise<JobCard | null> {
  const { rows } = await pool.query<JobCardRow>(`${SELECT} where jc.id = $1`, [id]);
  return rows[0] ? rowToJobCard(rows[0]) : null;
}

async function nextJobCardNo(client: PoolClient): Promise<string> {
  const { rows } = await client.query<{ n: string }>(`select nextval('job_card_seq')::text as n`);
  return `JC-${rows[0].n.padStart(6, '0')}`;
}

export async function createJobCard(orderId: string, technicianId: string): Promise<JobCard> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const jobCardNo = await nextJobCardNo(client);
    const { rows } = await client.query<{ id: string }>(
      `insert into job_cards (job_card_no, order_id, technician_id) values ($1,$2,$3) returning id`,
      [jobCardNo, orderId, technicianId]
    );
    await client.query('COMMIT');
    const created = await getJobCardById(rows[0].id);
    if (!created) throw new Error('Failed to read back created job card.');
    return created;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/**
 * `clientTimestamp` lets a check-in/check-out captured while offline keep the moment it
 * actually happened once it syncs, rather than being stamped with whenever the device
 * happens to regain signal — otherwise a technician who checks in at 9am in a basement with
 * no signal and only syncs at 11am would show two lost hours on total_hours. Both endpoints
 * are naturally idempotent (the WHERE clause only matches the first call), so a queued action
 * replayed after a partial sync or a retry is always safe.
 */
/* Checking in is taking the job: the card becomes the checking-in technician's, whoever
   happened to open it first. That is who the office is told did the work, and on a job for
   nobody it is what keeps a second technician from working it too. */
export async function checkInJobCard(id: string, clientTimestamp: string | undefined, technicianId: string): Promise<JobCard | null> {
  await pool.query(
    `update job_cards set check_in_at = coalesce($2::timestamptz, now()), status = 'in_progress', technician_id = $3
     where id = $1 and check_in_at is null`,
    [id, clientTimestamp ?? null, technicianId]
  );
  return getJobCardById(id);
}

export async function checkOutJobCard(id: string, clientTimestamp?: string): Promise<JobCard | null> {
  await pool.query(
    `update job_cards set check_out_at = coalesce($2::timestamptz, now()),
       total_hours = round(extract(epoch from (coalesce($2::timestamptz, now()) - check_in_at)) / 3600.0, 2)
     where id = $1 and check_in_at is not null and check_out_at is null`,
    [id, clientTimestamp ?? null]
  );
  return getJobCardById(id);
}

export interface JobCardPatch {
  vehicleRegistration?: string | null;
  jobNotes?: string;
  materials?: JobCardMaterial[];
  /** Order item ids the technician ticked. Already narrowed to this
   *  order's own items by the route. */
  partsDone?: string[];
  /** v219.8: the dispenser checks as answered — already narrowed to the order's own checklist by the route. */
  dispenserAnswers?: DispenserAnswer[];
  /** V10.1 CO-1: a call-out's answers — already checked against the order's own brief by the route. */
  calloutRecord?: CalloutRecord;
}

export async function patchJobCard(id: string, patch: JobCardPatch): Promise<JobCard | null> {
  const fields: string[] = [];
  const values: unknown[] = [];
  let i = 1;
  if (patch.vehicleRegistration !== undefined) {
    fields.push(`vehicle_registration = $${i++}`);
    values.push(patch.vehicleRegistration);
  }
  if (patch.jobNotes !== undefined) {
    fields.push(`job_notes = $${i++}`);
    values.push(patch.jobNotes);
  }
  if (patch.materials !== undefined) {
    fields.push(`materials = $${i++}::jsonb`);
    values.push(JSON.stringify(patch.materials));
  }
  if (fields.length > 0) {
    /* v99: the notes, materials or vehicle saved — Save progress (or check-out) — is
       when the card was last saved; a tick on its own is not. */
    fields.push('progress_saved_at = now()');
    const idAt = i;
    await pool.query(`update job_cards set ${fields.join(', ')} where id = $${idAt}`, [...values, id]);
  }
  /* Which parts were done is the answer the office acts on, and it has
     been sent by the time the card is closed — so it can only change
     while the card is open. */
  /* v219.8: the dispenser checks, as the ticks: only while the card is open. */
  if (patch.dispenserAnswers !== undefined) {
    await pool.query(`update job_cards set dispenser_answers = $2::jsonb where id = $1 and status <> 'closed'`,
      [id, JSON.stringify(patch.dispenserAnswers)]);
  }
  /* V10.1 CO-1: a call-out's record, as the ticks: only while the card is open; saving it is saving progress. */
  if (patch.calloutRecord !== undefined) {
    await pool.query(`update job_cards set callout_record = $2::jsonb, progress_saved_at = now() where id = $1 and status <> 'closed'`,
      [id, JSON.stringify(patch.calloutRecord)]);
  }
  if (patch.partsDone !== undefined) {
    await pool.query(`update job_cards set parts_done = $2::uuid[] where id = $1 and status <> 'closed'`,
      [id, patch.partsDone]);
  }
  return getJobCardById(id);
}

export interface CloseJobCardInput {
  signeeName: string;
  customerSignature: string;
  technicianSignature: string;
  /** v219.8: on a dispenser service with a Fail, the customer's word that they were told. */
  toldOfFail?: boolean;
}

export async function closeJobCard(id: string, input: CloseJobCardInput, client: PoolClient, calloutReport: CalloutReport | null = null): Promise<void> {
  await client.query(
    `update job_cards set status = 'closed', closed_at = now(), signee_name = $2, customer_signature = $3, technician_signature = $4,
            told_of_fail = coalesce($5, told_of_fail), callout_report = coalesce($6::jsonb, callout_report)
     where id = $1`,
    [id, input.signeeName, input.customerSignature, input.technicianSignature, input.toldOfFail ?? null, calloutReport ? JSON.stringify(calloutReport) : null]
  );
  /* And into delivery_media as bytes, on this same transaction — a
     closed job card without its signatures is not a closed job card.
     The base64 columns above stay until the carry-across has been seen
     to be right in production; dropping them is a later migration. */
  await storeJobCardMedia(
    id,
    [
      ['customer-signature', input.customerSignature],
      ['technician-signature', input.technicianSignature]
    ],
    client
  );
}

export async function markProgressEmailSent(id: string, address: string): Promise<void> {
  await pool.query(`update job_cards set progress_email_sent_to = $2, progress_email_sent_at = now() where id = $1`, [id, address]);
}
