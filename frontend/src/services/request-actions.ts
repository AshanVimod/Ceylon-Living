"use server";

import type { ActionResult, ActionState } from "@/lib/action-result";
import { customRequestSchema } from "@/lib/validation/more";
import { mockData } from "@/mocks/db";
import { formToObject, newId, parseInput, requireActor, runAction, UserError } from "./action-helpers";
import { canPost } from "./community";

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
    return {
      ok: true,
      message:
        "Request sent. The maker usually replies within three working days; you’ll find the reply under My account → Requests.",
    };
  });
}
