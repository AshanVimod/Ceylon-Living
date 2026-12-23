"use server";

import * as marketplace from "@ceyliving/backend/marketplace";
import { refresh, updateTag } from "next/cache";
import { headers } from "next/headers";
import type { ActionResult, ActionState } from "@/lib/action-result";
import { checkoutSchema } from "@/lib/validation/checkout";
import { id } from "@/lib/validation/common";
import { orderTransitionSchema } from "@/lib/validation/order";
import { formToObject, parseInput, requireActor, runAction } from "./action-helpers";
import { CATALOGUE_TAG } from "./catalogue";
import { findPlacedOrder } from "./orders";
import { currentUser } from "./session";

export type PlaceOrderResult = ActionResult & { orderId?: string; whatsappUrl?: string };

/** Creates the order. Customers don't need an account. */
export async function placeOrderAction(_: ActionState, form: FormData): Promise<PlaceOrderResult> {
  return runAction<PlaceOrderResult>(async () => {
    const { idempotencyKey, lines, "cf-turnstile-response": check, ...shippingAddress } = formToObject(form);
    const input = parseInput(checkoutSchema, { idempotencyKey, lines: parseJson(lines), shippingAddress });
    await marketplace.limitOrders(await headers(), check);
    const orderId = await marketplace.placeOrder(input, (await currentUser())?.id);
    updateTag(CATALOGUE_TAG); // the stock changed
    return { ok: true, orderId, whatsappUrl: (await findPlacedOrder(orderId))?.whatsappUrl };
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
    const seller = await requireActor();
    const input = parseInput(orderTransitionSchema, formToObject(form));
    await marketplace.moveOrder(seller.id, input);
    refresh();
    return { ok: true, message: `Order updated: ${input.to.toLowerCase().replace("_", " ")}.` };
  });
}

/** The customer says the parcel arrived. They can review the items after that. */
export async function confirmDeliveryAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActor();
    await marketplace.confirmDelivery(user.id, parseInput(id, form.get("sellerOrderId")));
    refresh();
    return { ok: true, message: "Thanks for confirming. You can now review what you bought." };
  });
}
