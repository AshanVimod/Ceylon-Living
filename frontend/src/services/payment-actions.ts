"use server";

import { refresh } from "next/cache";
import type { ActionResult, ActionState } from "@/lib/action-result";
import { MS, SELLER_ACCEPT_DEADLINE_DAYS } from "@/lib/config";
import { formatLkr } from "@/lib/format";
import { cancelUnpaidSchema, paymentReceivedSchema, refundSchema } from "@/lib/validation/payment";
import { mockData } from "@/mocks/db";
import { formToObject, parseInput, requireAdmin, runAction, UserError } from "./action-helpers";
import { audit } from "./audit";
import { notify } from "./notifications";

function pendingOrder(orderId: string) {
  const order = mockData().orders.find((o) => o.id === orderId);
  if (!order) throw new UserError("Order not found.");
  if (order.paymentStatus !== "PENDING") throw new UserError("This order isn’t waiting for payment any more.");
  return order;
}

/** An admin saw the money in the bank account: the order is paid and goes to the makers. */
export async function paymentReceivedAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireAdmin();
    const input = parseInput(paymentReceivedSchema, formToObject(form));
    const order = pendingOrder(input.orderId);
    const { orders, sellerOrders, shops } = mockData();
    const used = orders.find((o) => o.paymentReference?.toLowerCase() === input.reference.toLowerCase());
    if (used)
      throw new UserError("Check the slip again.", { reference: `Already used for order ${used.orderNumber}.` });
    const now = new Date();
    const paidAt = now.toISOString();
    Object.assign(order, { paymentStatus: "PAID", paidAt, paymentReference: input.reference });
    for (const so of sellerOrders.filter((x) => x.orderId === order.id)) {
      const acceptDeadlineAt = new Date(now.getTime() + SELLER_ACCEPT_DEADLINE_DAYS * MS.day).toISOString();
      Object.assign(so, { status: "NEW", updatedAt: paidAt, acceptDeadlineAt });
      const owner = shops.find((s) => s.id === so.shopId)?.ownerId;
      notify(owner, "order.new", `New order ${order.orderNumber} to accept`, `/seller/orders/${so.id}`);
    }
    const title = `We received your payment for ${order.orderNumber}`;
    notify(order.customerId, "order.paid", title, `/account/orders/${order.orderNumber}`);
    audit(admin.id, "order.paid", "ORDER", order.id, {
      reason: `Bank reference ${input.reference}, ${formatLkr(order.totalCents)}`,
      before: "PENDING",
      after: "PAID",
    });
    refresh();
    return { ok: true, message: `${order.orderNumber} is paid. The makers have been told.` };
  });
}

/** An admin cancels an order nobody paid for. */
export async function cancelUnpaidAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireAdmin();
    const input = parseInput(cancelUnpaidSchema, formToObject(form));
    const order = pendingOrder(input.orderId);
    order.paymentStatus = "EXPIRED";
    const updatedAt = new Date().toISOString();
    for (const so of mockData().sellerOrders)
      if (so.orderId === order.id) Object.assign(so, { status: "CANCELLED", cancelReason: input.reason, updatedAt });
    const title = `Your order ${order.orderNumber} was cancelled`;
    notify(order.customerId, "order.cancelled", title, `/account/orders/${order.orderNumber}`);
    audit(admin.id, "order.cancelled", "ORDER", order.id, {
      reason: input.reason,
      before: "PENDING",
      after: "EXPIRED",
    });
    refresh();
    return { ok: true, message: `${order.orderNumber} cancelled.` };
  });
}

/** An admin sent the money back for a paid order the maker cancelled. */
export async function refundSentAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireAdmin();
    const input = parseInput(refundSchema, formToObject(form));
    const { orders, sellerOrders } = mockData();
    const so = sellerOrders.find((x) => x.id === input.sellerOrderId);
    const order = orders.find((o) => o.id === so?.orderId && o.paidAt);
    if (!so || !order || so.status !== "CANCELLED") throw new UserError("There’s nothing to refund on this order.");
    Object.assign(so, { status: "REFUNDED", updatedAt: new Date().toISOString() });
    const all = sellerOrders.filter((x) => x.orderId === order.id).every((x) => x.status === "REFUNDED");
    order.paymentStatus = all ? "REFUNDED" : "PARTIALLY_REFUNDED";
    const amount = formatLkr(so.subtotalCents + so.shippingCents);
    const title = `We sent back ${amount} for ${order.orderNumber}`;
    notify(order.customerId, "order.refunded", title, `/account/orders/${order.orderNumber}`);
    audit(admin.id, "order.refunded", "ORDER", order.id, { reason: `Bank reference ${input.reference}, ${amount}` });
    refresh();
    return { ok: true, message: "Refund recorded." };
  });
}
