"use server";

import * as marketplace from "@ceyliving/backend/marketplace";
import { refresh, updateTag } from "next/cache";
import type { ActionResult, ActionState } from "@/lib/action-result";
import { cancelPaidSchema, cancelUnpaidSchema, paymentReceivedSchema, refundSchema } from "@/lib/validation/payment";
import { formToObject, parseInput, requireAdmin, runAction } from "./action-helpers";
import { CATALOGUE_TAG } from "./catalogue";

/** An admin saw the money in the bank account: the order is paid and goes to the makers. */
export async function paymentReceivedAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireAdmin();
    const { orderId, reference } = parseInput(paymentReceivedSchema, formToObject(form));
    const orderNumber = await marketplace.confirmPayment(admin.id, orderId, reference);
    refresh();
    return { ok: true, message: `${orderNumber} is paid. The makers have been told.` };
  });
}

/** An admin cancels an order nobody paid for. */
export async function cancelUnpaidAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireAdmin();
    const { orderId, reason } = parseInput(cancelUnpaidSchema, formToObject(form));
    const orderNumber = await marketplace.cancelUnpaidOrder(admin.id, orderId, reason);
    updateTag(CATALOGUE_TAG); // the items are back in stock
    refresh();
    return { ok: true, message: `${orderNumber} cancelled.` };
  });
}

/** An admin cancels one shop's part of an order that is already paid. The refund then waits on the Payments page. */
export async function cancelPaidAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireAdmin();
    const orderNumber = await marketplace.cancelPaidOrder(admin.id, parseInput(cancelPaidSchema, formToObject(form)));
    updateTag(CATALOGUE_TAG); // items may be back in stock
    refresh();
    return { ok: true, message: `${orderNumber} cancelled. Now send the refund.` };
  });
}

/** An admin sent the money back for a paid order that was cancelled. */
export async function refundSentAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireAdmin();
    const { sellerOrderId, reference } = parseInput(refundSchema, formToObject(form));
    await marketplace.recordRefund(admin.id, sellerOrderId, reference);
    refresh();
    return { ok: true, message: "Refund recorded." };
  });
}
