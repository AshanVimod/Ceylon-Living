"use server";

import type { ActionResult, ActionState } from "@/lib/action-result";
import { checkoutSchema } from "@/lib/validation/checkout";
import { formToObject, parseInput, runAction } from "./action-helpers";
import { placeOrder } from "./orders";
import { currentUser } from "./session";

export type PlaceOrderResult = ActionResult & { orderId?: string; whatsappUrl?: string };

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
