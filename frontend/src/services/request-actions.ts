"use server";

import * as marketplace from "@ceyliving/backend/marketplace";
import { refresh } from "next/cache";
import type { ActionResult, ActionState } from "@/lib/action-result";
import { customRequestSchema, declineRequestSchema, quoteResponseSchema, quoteSchema } from "@/lib/validation/more";
import { formToObject, parseInput, requireActor, runAction, UserError } from "./action-helpers";
import { canPost } from "./community";

/** A customer asks a maker for something made to order. */
export async function createCustomRequestAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActor();
    if (!canPost(user)) throw new UserError("Your account can’t send requests right now. You can still shop as usual.");
    const { shopId, message, budget } = parseInput(customRequestSchema, formToObject(form));
    await marketplace.createRequest(user, { shopId, message, budgetCents: budget });
    return {
      ok: true,
      message:
        "Request sent. The maker usually replies within three working days; you’ll find the reply under My account → Requests.",
    };
  });
}

export async function quoteRequestAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const seller = await requireActor();
    const { price, ...input } = parseInput(quoteSchema, formToObject(form));
    await marketplace.quoteRequest(seller.id, { ...input, priceCents: price });
    refresh();
    return { ok: true, message: "Quote sent." };
  });
}

export async function declineRequestAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const seller = await requireActor();
    const { requestId, reason } = parseInput(declineRequestSchema, formToObject(form));
    await marketplace.declineRequest(seller.id, requestId, reason);
    refresh();
    return { ok: true, message: "Request declined." };
  });
}

/** The customer accepts or declines a quote. */
export async function respondToQuoteAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActor();
    const { requestId, response } = parseInput(quoteResponseSchema, formToObject(form));
    await marketplace.respondToQuote(user.id, requestId, response === "accept");
    refresh();
    return {
      ok: true,
      message: response === "accept" ? "Quote accepted. The maker will list it for you to buy." : "Quote declined.",
    };
  });
}
