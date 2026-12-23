"use server";

import * as marketplace from "@ceyliving/backend/marketplace";
import { refresh } from "next/cache";
import type { ActionResult, ActionState } from "@/lib/action-result";
import { payoutPaidSchema } from "@/lib/validation/more";
import { formToObject, parseInput, requireAdmin, runAction } from "./action-helpers";

/** Makes one statement per shop from its delivered orders. */
export async function generatePayoutsAction(): Promise<ActionResult> {
  return runAction(async () => {
    const created = await marketplace.generatePayouts((await requireAdmin()).id);
    refresh();
    return {
      ok: true,
      message: created ? `${created} payout statement(s) created.` : "Nothing is ready to pay out yet.",
    };
  });
}

export async function markPayoutPaidAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireAdmin();
    const { payoutId, reference } = parseInput(payoutPaidSchema, formToObject(form));
    await marketplace.markPayoutPaid(admin.id, payoutId, reference);
    refresh();
    return { ok: true, message: "Marked as paid." };
  });
}
