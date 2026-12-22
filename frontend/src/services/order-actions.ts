"use server";

import { refresh } from "next/cache";
import type { ActionResult, ActionState } from "@/lib/action-result";
import { checkoutSchema } from "@/lib/validation/checkout";
import type { SellerOrderStatus } from "@/lib/types";
import { id } from "@/lib/validation/common";
import { orderTransitionSchema } from "@/lib/validation/order";
import { mockData } from "@/mocks/db";
import { formToObject, parseInput, requireActor, runAction, UserError } from "./action-helpers";
import { notify } from "./notifications";
import { placeOrder } from "./orders";
import { currentUser } from "./session";
import { assertMove, findShopByOwner } from "./shops";

export type PlaceOrderResult = ActionResult & { orderId?: string; whatsappUrl?: string };

const SELLER_FLOW: Partial<Record<SellerOrderStatus, readonly SellerOrderStatus[]>> = {
  NEW: ["ACCEPTED", "CANCELLED"],
  ACCEPTED: ["IN_PROGRESS", "DISPATCHED", "CANCELLED"],
  IN_PROGRESS: ["DISPATCHED", "CANCELLED"],
};

/** Creates the order. Customers don't need an account. */
export async function placeOrderAction(_: ActionState, form: FormData): Promise<PlaceOrderResult> {
  return runAction<PlaceOrderResult>(async () => {
    const { idempotencyKey, lines, ...shippingAddress } = formToObject(form);
    const input = parseInput(checkoutSchema, { idempotencyKey, lines: parseJson(lines), shippingAddress });
    const { order, whatsappUrl } = await placeOrder(input, (await currentUser())?.id);
    return { ok: true, orderId: order.id, whatsappUrl };
  });
}

function parseJson(value: unknown): unknown {
  try {
    return JSON.parse(String(value));
  } catch {
    return undefined;
  }
}

/** The seller accepts, makes, sends or cancels an order of their own shop. */
export async function transitionOrderAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActor();
    const input = parseInput(orderTransitionSchema, formToObject(form));
    const shop = user.role === "SELLER" ? await findShopByOwner(user.id) : undefined;
    const { orders, sellerOrders } = mockData();
    const so = sellerOrders.find((x) => x.id === input.sellerOrderId && x.shopId === shop?.id);
    const order = orders.find((o) => o.id === so?.orderId);
    if (!shop || !so || !order) throw new UserError("Order not found.");
    assertMove(SELLER_FLOW, so.status, input.to, "order");
    const now = new Date().toISOString();
    Object.assign(so, { status: input.to, updatedAt: now });
    if (input.to === "ACCEPTED") so.acceptedAt = now;
    if (input.to === "DISPATCHED")
      Object.assign(so, { courierName: input.courierName, trackingRef: input.trackingRef, dispatchedAt: now });
    if (input.to === "CANCELLED") so.cancelReason = input.reason;
    const what = {
      ACCEPTED: "was accepted by the maker",
      IN_PROGRESS: "is being made",
      DISPATCHED: "is on its way",
      CANCELLED: "was cancelled",
    }[input.to];
    const title = `Your order ${order.orderNumber} from ${shop.name} ${what}`;
    notify(order.customerId, `order.${input.to.toLowerCase()}`, title, `/account/orders/${order.orderNumber}`);
    refresh();
    return { ok: true, message: `Order updated: ${so.status.toLowerCase().replace("_", " ")}.` };
  });
}

/** The customer says the parcel arrived. They can review the items after that. */
export async function confirmDeliveryAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActor();
    const sellerOrderId = parseInput(id, form.get("sellerOrderId"));
    const { orders, sellerOrders, shops } = mockData();
    const so = sellerOrders.find((x) => x.id === sellerOrderId);
    const order = orders.find((o) => o.id === so?.orderId && o.customerId === user.id);
    if (!so || !order) throw new UserError("Order not found.");
    assertMove({ DISPATCHED: ["COMPLETED"] }, so.status, "COMPLETED", "order");
    const now = new Date().toISOString();
    Object.assign(so, { status: "COMPLETED", completedAt: now, updatedAt: now });
    const owner = shops.find((s) => s.id === so.shopId)?.ownerId;
    notify(owner, "order.completed", `${order.orderNumber} was delivered`, `/seller/orders/${so.id}`);
    refresh();
    return { ok: true, message: "Thanks for confirming. You can now review what you bought." };
  });
}
