"use server";

import * as marketplace from "@ceyliving/backend/marketplace";
import { refresh } from "next/cache";
import type { ActionResult, ActionState } from "@/lib/action-result";
import { id } from "@/lib/validation/common";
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

export type BankDetails = Awaited<ReturnType<typeof marketplace.payoutBankDetails>>;

/** The full account number, only when an admin asks for it. */
export async function showBankDetailsAction(
  _: ActionState,
  form: FormData,
): Promise<ActionResult & { details?: BankDetails }> {
  return runAction<ActionResult & { details?: BankDetails }>(async () => {
    const admin = await requireAdmin();
    return { ok: true, details: await marketplace.payoutBankDetails(admin.id, parseInput(id, form.get("payoutId"))) };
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
