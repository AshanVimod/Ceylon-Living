"use server";

import { refresh } from "next/cache";
import type { ActionResult, ActionState } from "@/lib/action-result";
import type { CustomRequest } from "@/lib/types";
import { customRequestSchema, declineRequestSchema, quoteResponseSchema, quoteSchema } from "@/lib/validation/more";
import { mockData } from "@/mocks/db";
import { formToObject, newId, parseInput, requireActor, runAction, UserError } from "./action-helpers";
import { canPost } from "./community";
import { notify } from "./notifications";
import { effectiveStatus } from "./requests";
import { findShopByOwner } from "./shops";

/** A customer asks a maker for something made to order. */
export async function createCustomRequestAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActor();
    if (!canPost(user)) throw new UserError("Your account can’t send requests right now. You can still shop as usual.");
    const input = parseInput(customRequestSchema, formToObject(form));
    const data = mockData();
    const shop = data.shops.find((s) => s.id === input.shopId && s.status === "ACTIVE");
    if (!shop) throw new UserError("That maker isn’t taking requests right now.");
    if (shop.ownerId === user.id) throw new UserError("You can’t send a request to your own shop.");
    const now = new Date().toISOString();
    data.customRequests.push({
      id: newId("req"),
      customerId: user.id,
      customerName: user.name,
      shopId: shop.id,
      message: input.message,
      budgetCents: input.budget,
      status: "OPEN",
      createdAt: now,
      updatedAt: now,
    });
    notify(shop.ownerId, "request.created", `New custom request from ${user.name}`, "/seller/requests");
    return {
      ok: true,
      message:
        "Request sent. The maker usually replies within three working days; you’ll find the reply under My account → Requests.",
    };
  });
}

/** The request, if it was sent to the signed-in seller's own shop. */
async function ownShopRequest(requestId: string) {
  const user = await requireActor();
  const shop = user.role === "SELLER" ? await findShopByOwner(user.id) : undefined;
  const request = mockData().customRequests.find((r) => r.id === requestId && r.shopId === shop?.id);
  if (!shop || !request) throw new UserError("Request not found.");
  return { shop, request };
}

function assertStatus(request: CustomRequest, allowed: CustomRequest["status"][]) {
  if (!allowed.includes(effectiveStatus(request))) throw new UserError("This request can’t be changed any more.");
}

export async function quoteRequestAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const input = parseInput(quoteSchema, formToObject(form));
    const { shop, request } = await ownShopRequest(input.requestId);
    assertStatus(request, ["OPEN"]);
    const now = new Date().toISOString();
    const quote = { priceCents: input.price, days: input.days, message: input.message, quotedAt: now };
    Object.assign(request, { status: "QUOTED", quote, updatedAt: now });
    notify(request.customerId, "request.quoted", `${shop.name} sent you a quote`, "/account/requests");
    refresh();
    return { ok: true, message: "Quote sent." };
  });
}

export async function declineRequestAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const input = parseInput(declineRequestSchema, formToObject(form));
    const { shop, request } = await ownShopRequest(input.requestId);
    assertStatus(request, ["OPEN", "QUOTED"]);
    Object.assign(request, { status: "DECLINED", declineReason: input.reason, updatedAt: new Date().toISOString() });
    notify(request.customerId, "request.declined", `${shop.name} can’t take on your request`, "/account/requests");
    refresh();
    return { ok: true, message: "Request declined." };
  });
}

/** The customer accepts or declines a quote. */
export async function respondToQuoteAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActor();
    const input = parseInput(quoteResponseSchema, formToObject(form));
    const { customRequests, shops } = mockData();
    const request = customRequests.find((r) => r.id === input.requestId && r.customerId === user.id);
    if (!request) throw new UserError("Request not found.");
    assertStatus(request, ["QUOTED"]);
    const accepted = input.response === "accept";
    Object.assign(request, { status: accepted ? "ACCEPTED" : "DECLINED", updatedAt: new Date().toISOString() });
    const title = `${user.name} ${accepted ? "accepted" : "declined"} your quote`;
    notify(shops.find((s) => s.id === request.shopId)?.ownerId, `request.${input.response}`, title, "/seller/requests");
    refresh();
    return {
      ok: true,
      message: accepted ? "Quote accepted. The maker will list it for you to buy." : "Quote declined.",
    };
  });
}
