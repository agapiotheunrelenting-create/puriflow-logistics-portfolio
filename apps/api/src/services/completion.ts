import { z } from 'zod';
import type { Delivery } from '@puriflow/shared';
import { withTransaction } from '../db/pool.js';
import { lockOrderForUpdate, markOrderCompleted, recordItemsDelivered, updateOpenRentalItemsForCustomer } from '../repo/orders.js';
import { lockCustomerForUpdate, updateCustomerBalance } from '../repo/customers.js';
import { getDeliveryByOrder, insertDelivery } from '../repo/deliveries.js';
import { insertHistoryEntry } from '../repo/history.js';
import { anythingHandedOver, balanceShort, closingBalance, countHandedOver, randText } from '@puriflow/shared';

export const completionPayloadSchema = z.object({
  // v111: each line with what was handed over, by its id (an older phone sent only the wording).
  items: z.array(z.object({ itemId: z.string().min(1).max(80).optional(), productName: z.string().min(1), qtyDelivered: z.number().int().min(0) })).min(1),
  bottlesDelivered: z.number().int().min(0),
  bottlesCollected: z.number().int().min(0),
  signeeName: z.string().min(1),
  customerSignature: z.string().min(20),
  driverSignature: z.string().min(20),
  photo: z.string().nullable().optional(),
  notes: z.string().optional().default(''),
  position: z
    .object({ lat: z.number(), lng: z.number(), accuracyM: z.number().nullable().optional() })
    .nullable()
    .optional(),
  // On an exchange the office marked for the free dispenser service: did the driver do it?
  // Not answered reads as not done, so the office keeps it owed for next month.
  dispenserServiced: z.boolean().nullable().optional(),
  /* Ops v148: on a rental stop, a faulty dispenser collected for the workshop — the fault as the driver saw it, and
     whether a working one was left. Absent from an older phone. */
  faultyDispenser: z.object({ fault: z.string().trim().max(500).default(''), swapped: z.boolean() }).nullable().optional(),
  /* Money taken at the door: how much, how, and the receipt or
     reference. Absent or zero when nothing was taken. */
  payment: z
    .object({
      amount: z.number().min(0).max(1_000_000),
      method: z.enum(['Cash', 'Card', 'EFT']),
      reference: z.string().trim().max(120).optional().default(''),
      /* v136: the receipt for card or cash, made small on the phone; or a card's slip emailed to the office.
         Not refused when missing: a completion queued on a phone before this release still goes through,
         and the office lists any payment without its receipt. */
      receipt: z.string().max(3_000_000).regex(/^data:image\/(jpeg|png|webp);base64,/, 'A photo of the receipt.').optional(),
      receiptEmailed: z.boolean().optional()
    })
    .nullable()
    .optional()
});

export type CompletionPayload = z.infer<typeof completionPayloadSchema>;

export class CompletionValidationError extends Error {}

/** v132: another driver already signed for this order. Not a retry: the caller keeps what was sent. */
export class HandledByError extends Error {
  constructor(readonly delivery: Delivery) {
    super('Handled by another driver.');
  }
}

export interface CompletionResult {
  delivery: Delivery;
  alreadyCompleted: boolean;
  /** The office had cancelled it and the driver did it anyway — recorded, and Ops told. */
  afterCancel?: boolean;
}

export async function completeOrder(
  orderId: string,
  driverId: string,
  driverIdNumber: string,
  vehicleRegistration: string | null,
  payload: CompletionPayload
): Promise<CompletionResult> {
  const existing = await getDeliveryByOrder(orderId);
  if (existing) {
    /* v132: a second driver is not a retry. */
    if (existing.driverId !== driverId) throw new HandledByError(existing);
    // Idempotency: return the existing record rather than erroring or duplicating (Backend Spec.md §4, §12).
    return { delivery: existing, alreadyCompleted: true };
  }

  return withTransaction(async (client) => {
    const order = await lockOrderForUpdate(orderId, client);
    if (!order) throw new CompletionValidationError('Order not found.');
    if (order.status === 'completed') {
      const already = await getDeliveryByOrder(orderId);
      if (already && already.driverId !== driverId) throw new HandledByError(already);
      if (already) return { delivery: already, alreadyCompleted: true };
      throw new CompletionValidationError('Order already completed but no delivery record exists — data integrity issue.');
    }

    const customer = await lockCustomerForUpdate(order.customerId, client);
    if (!customer) throw new CompletionValidationError('Customer not found.');

    /* ── Done after the office cancelled it ─────────────────────────
       A phone out of signal, or a driver already at the door, completes
       an order the office has since cancelled. It used to be refused
       (422), and the phone's offline queue then threw the signed record
       away — bottles that moved, recorded nowhere. A delivery that
       physically happened is always recorded: the order closes, the
       proof of delivery is kept, and Ops files it under Exceptions for
       a supervisor (its fulfilment endpoint does that for a cancelled
       reference). */
    const afterCancel = order.status === 'cancelled';
    /* A run that only collects empties has nothing to deliver, and was impossible to complete
       without typing a delivery that never happened. The office says which it is; without that
       word from the office, a delivery is still required, as before. */
    const collectOnly = order.bottlesExpected ? order.bottlesExpected.deliver === 0 : false;
    /* v111: what was handed over, line by line — the bottle line is the bottle count, every
       other line at most what was ordered (packages/shared/handedOver.ts). */
    const counted = countHandedOver(order.items, payload.items, {
      hasBottles: order.hasBottles, collectOnly, delivered: payload.bottlesDelivered, collected: payload.bottlesCollected
    });
    if (!anythingHandedOver(counted, { hasBottles: order.hasBottles, delivered: payload.bottlesDelivered, collected: payload.bottlesCollected })) {
      throw new CompletionValidationError('Nothing was handed over. Use Couldn\'t deliver instead, with the reason.');
    }
    if (order.hasBottles && !collectOnly && payload.bottlesDelivered <= 0) {
      throw new CompletionValidationError('Bottles delivered must be recorded before completion.');
    }
    if (order.hasBottles && collectOnly && payload.bottlesCollected <= 0) {
      throw new CompletionValidationError('Record the empties collected before completion.');
    }

    const opening = customer.bottleBalance;
    /* v99: the rental's contract bottles this visit places are held under
       the contract, not owed (the office sends how many: bottles.place). */
    const closing = order.hasBottles
      ? closingBalance(opening, payload.bottlesDelivered, payload.bottlesCollected, order.bottlesExpected?.place ?? 0, order.bottlesExpected?.placeOnSwap ?? 0)
      : opening;

    const delivery = await insertDelivery(
      {
        orderId,
        driverId,
        driverIdNumber,
        vehicleRegistration,
        bottlesOpening: opening,
        bottlesDelivered: order.hasBottles ? payload.bottlesDelivered : 0,
        bottlesCollected: order.hasBottles ? payload.bottlesCollected : 0,
        bottlesClosing: closing,
        signeeName: payload.signeeName,
        customerSignature: payload.customerSignature,
        driverSignature: payload.driverSignature,
        photo: payload.photo ?? null,
        notes: payload.notes ?? '',
        lat: payload.position?.lat ?? null,
        lng: payload.position?.lng ?? null,
        accuracyM: payload.position?.accuracyM ?? null,
        dispenserServiced: order.dispenserServiceDue ? payload.dispenserServiced === true : null,
        faultyDispenser: order.kind === 'rental' && payload.faultyDispenser ? payload.faultyDispenser : null,
        payment:
          payload.payment && payload.payment.amount > 0
            ? { amount: Math.round(payload.payment.amount * 100) / 100, method: payload.payment.method, reference: payload.payment.reference || null,
                receipt: payload.payment.method === 'EFT' ? null : payload.payment.receipt ?? null,
                receiptEmailed: payload.payment.method === 'Card' && !payload.payment.receipt && payload.payment.receiptEmailed === true }
            : null
      },
      client
    );

    if (order.hasBottles) {
      await updateCustomerBalance(customer.id, closing, client);
    }
    await recordItemsDelivered(orderId, counted, client);
    await markOrderCompleted(orderId, client);

    const detail =
      counted.map((i) => `${i.qtyDelivered < i.qtyOrdered && !i.bottles ? `${i.qtyDelivered} of ${i.qtyOrdered}` : i.qtyDelivered} × ${i.productName}`).join(' · ') +
      (order.hasBottles ? ` · ${payload.bottlesCollected} collected` : '') +
      (order.dispenserServiceDue
        ? payload.dispenserServiced === true ? ' · dispenser serviced' : ' · dispenser service not done'
        : '') +
      (order.kind === 'rental' && payload.faultyDispenser
        ? ` · faulty dispenser collected${payload.faultyDispenser.swapped ? ', a working one left' : ''}` : '') +
      (payload.payment && payload.payment.amount > 0
        ? ` · ${randText(payload.payment.amount)} taken (${payload.payment.method}${payload.payment.reference ? `, ${payload.payment.reference}` : ''})`
        : '');
    await insertHistoryEntry(
      {
        customerId: customer.id,
        orderId,
        title: order.kind === 'rental' ? order.source || 'Monthly round' : order.typeLabel,
        detail: afterCancel ? `${detail} · done after the office cancelled it` : detail,
        balance: order.hasBottles ? closing : null
      },
      client
    );

    return { delivery, alreadyCompleted: false, afterCancel };
  });
}

/** Kept for parity with the prototype's on-arrival balance text; not persisted. */
export function bottlePositionSummary(balance: number): string {
  return balanceShort(balance);
}

export async function propagateQuotaToOpenOrders(customerId: string, productName: string, qty: number): Promise<void> {
  await updateOpenRentalItemsForCustomer(customerId, productName, qty);
}
