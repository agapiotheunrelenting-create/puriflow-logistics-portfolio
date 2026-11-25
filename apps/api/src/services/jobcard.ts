import { z } from 'zod';
import type { DispenserCheckDef, JobCard } from '@puriflow/shared';
import { JOB_CARD_MATERIAL_GROUPS, NOT_FITTED_REASONS, calloutProblems, calloutReport, dispenserChecksProblem, dispenserFailed, type CalloutBrief, type CalloutRecord, type CalloutReport } from '@puriflow/shared';
import { withTransaction } from '../db/pool.js';
import { lockOrderForUpdate, markOrderCompleted } from '../repo/orders.js';
import { lockCustomerForUpdate } from '../repo/customers.js';
import { insertHistoryEntry } from '../repo/history.js';
import { closeJobCard as closeJobCardRow, getJobCardByOrder } from '../repo/jobcards.js';

export class JobCardValidationError extends Error {}

export const jobCardMaterialSchema = z.object({
  description: z.string().min(1),
  partModel: z.string().optional().default(''),
  qty: z.number().min(0),
  unit: z.string().optional().default(''),
  /* SiteVision Phase 4: an extra part picked from the office's price book. */
  productId: z.string().max(80).optional(),
  /* V10.1 CO-8 (§I): what the line is. Optional: a card (or a phone) from before CO-8 sends none, and its line reads as
     used, as it always did. */
  group: z.enum(JOB_CARD_MATERIAL_GROUPS).optional(),
  /* V10.1 CO-8: why a part was not fitted — only on a "not-fitted" line. */
  reason: z.enum(NOT_FITTED_REASONS).optional()
}).refine((m) => !m.reason || m.group === 'not-fitted', { message: 'A reason goes only on a part not fitted.', path: ['reason'] });

/* V10.1 CO-1: the shape of a call-out record as the phone saves it. Sizes are bounded; what the answers mean is the
   template's (packages/shared/src/callout.ts). */
const short = (n: number) => z.string().max(n);
const fieldAnswerSchema = z.object({
  v: z.union([short(600), z.number().finite(), z.array(short(80)).max(20), z.null()]).optional(),
  dims: z.object({ h: z.number().finite().nonnegative().nullable().optional(), w: z.number().finite().nonnegative().nullable().optional(),
    d: z.number().finite().nonnegative().nullable().optional() }).optional(),
  how: z.enum(['measured', 'estimated']).optional(),
  result: z.enum(['pass', 'issue', 'not-tested', 'not-accessible', 'na']).optional(),
  note: short(600).optional()
});
export const calloutRecordSchema = z.object({
  template: short(40),
  version: z.number().int().min(1).max(1000),
  answers: z.record(short(120), fieldAnswerSchema).refine((a) => Object.keys(a).length <= 3000, { message: 'Too many answers.' }),
  findings: z.array(z.object({
    id: short(64), type: short(60), where: short(200), before: z.enum(['yes', 'no', 'uncertain', '']), severity: z.enum(['low', 'medium', 'high', 'unsafe', '']),
    observation: short(1000), action: short(600), who: z.enum(['puriflow', 'customer', 'plumber', 'electrician', 'supplier', '']), quote: z.boolean(),
    /* CO-7b: the notebook photos that show it (ids, label, when), and why there is none where one is needed. */
    photos: z.array(z.object({ id: z.string().uuid(), label: short(20), takenAt: z.string().datetime({ offset: true }) })).max(10).optional(),
    noPhotoWhy: short(200).optional()
  })).max(60),
  outcome: z.object({ code: short(40), reason: short(600), next: short(600) }).optional()
});

export const jobCardPatchSchema = z.object({
  vehicleRegistration: z.string().nullable().optional(),
  jobNotes: z.string().optional(),
  materials: z.array(jobCardMaterialSchema).optional(),
  /** The order items the technician ticked as replaced (a service) or
   *  fitted (an installation). */
  partsDone: z.array(z.string().uuid()).max(500).optional(),
  /** v105: Save progress pressed (not a tick on its own): the office is told how far the card has got. */
  announce: z.boolean().optional(),
  /** v219.8 (SB218-O5): a dispenser service's checks — Pass, Fail or Not applicable, a note on a Fail. */
  dispenserAnswers: z.array(z.object({
    key: z.string().min(1).max(40),
    answer: z.enum(['pass', 'fail', 'na']),
    note: z.string().max(300).default('')
  })).max(40).optional(),
  /** V10.1 CO-1: a call-out's answers, findings and outcome (the route keeps only what belongs to the order's own brief). */
  calloutRecord: calloutRecordSchema.optional()
});

export const closeJobCardSchema = z.object({
  signeeName: z.string().min(1),
  customerSignature: z.string().min(20),
  technicianSignature: z.string().min(20),
  /** v219.8: a dispenser service with a Fail — the customer was told (SB-DSP-fail). */
  toldOfFail: z.boolean().optional()
});

/**
 * Closing a job card finalises it the same way completing a delivery finalises an order — one
 * transaction: lock the order, mark it completed, write a history entry, mark the job card
 * closed with its signatures. Unlike a driver's bottle-based delivery there's no balance to
 * update, but the same "never leave it half-done" guarantee applies.
 */
export async function closeJobCard(
  orderId: string,
  jobCardId: string,
  input: { signeeName: string; customerSignature: string; technicianSignature: string; toldOfFail?: boolean },
  dispenser: DispenserCheckDef | null = null,
  callout: CalloutBrief | null = null
): Promise<{ jobCard: JobCard; alreadyClosed: boolean }> {
  const existing = await getJobCardByOrder(orderId);
  if (existing?.status === 'closed') {
    return { jobCard: existing, alreadyClosed: true };
  }
  if (!existing?.checkInAt) throw new JobCardValidationError('Check in before closing the job card.');
  if (!existing?.checkOutAt) throw new JobCardValidationError('Check out before closing the job card.');
  /* v219.8 (SB218-O5): a dispenser service closes only with every check answered, a note on each Fail, and — with a
     Fail — the customer's word that they were told (the hand-back the customer signs). */
  if (dispenser) {
    const problem = dispenserChecksProblem(dispenser, existing.dispenserAnswers);
    if (problem) throw new JobCardValidationError(problem);
    if (dispenserFailed(dispenser, existing.dispenserAnswers).length && input.toldOfFail !== true) {
      throw new JobCardValidationError('The customer must confirm they were told what failed.');
    }
  }

  /* V10.1 CO-1: a call-out closes only when its card stands — the water source confirmed, each system recorded (unless
     the visit could not go ahead), a note on every Issue found, a reason on every Not tested, and the outcome (with why). */
  if (callout) {
    const problems = calloutProblems(callout, existing.calloutRecord ?? null);
    if (problems.length) throw new JobCardValidationError(`Still required: ${problems.join('; ')}.`);
  }

  return withTransaction(async (client) => {
    const order = await lockOrderForUpdate(orderId, client);
    if (!order) throw new JobCardValidationError('Order not found.');
    if (order.status === 'completed') {
      const already = await getJobCardByOrder(orderId);
      if (already) return { jobCard: already, alreadyClosed: true };
      throw new JobCardValidationError('Order already completed but no job card exists — data integrity issue.');
    }

    const customer = await lockCustomerForUpdate(order.customerId, client);
    if (!customer) throw new JobCardValidationError('Customer not found.');

    /* V10.1 CO-1 (Stage C S3, §J3): the card is read again under the lock (a save from a second phone cannot slip in between
       the check and the close), checked again, and its report kept as signed. */
    let signedReport: CalloutReport | null = null;
    if (callout) {
      const { rows: [locked] } = await client.query<{ callout_record: CalloutRecord | null }>(
        'select callout_record from job_cards where id = $1 for update', [jobCardId]);
      const problems = calloutProblems(callout, locked?.callout_record ?? null);
      if (problems.length) throw new JobCardValidationError(`Still required: ${problems.join('; ')}.`);
      signedReport = calloutReport(callout, locked!.callout_record!);
    }

    await closeJobCardRow(jobCardId, input, client, signedReport);
    await markOrderCompleted(orderId, client);
    await insertHistoryEntry(
      {
        customerId: customer.id,
        orderId,
        title: order.typeLabel,
        detail: order.serviceType ?? order.typeLabel,
        balance: null
      },
      client
    );

    const jobCard = await getJobCardByOrder(orderId, client);
    if (!jobCard) throw new Error('Failed to read back closed job card.');
    return { jobCard, alreadyClosed: false };
  });
}
