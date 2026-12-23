"use server";

import { setFees, setWhatsAppNumber } from "@ceyliving/backend/marketplace";
import { refresh, updateTag } from "next/cache";
import type { ActionResult, ActionState } from "@/lib/action-result";
import { feesSchema, settingsSchema } from "@/lib/validation/settings";
import { formToObject, parseInput, requireAdmin, runAction } from "./action-helpers";
import { SETTINGS_TAG } from "./settings";

/** An admin changes where customers' orders are sent. */
export async function saveWhatsAppNumberAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireAdmin();
    const { whatsappNumber } = parseInput(settingsSchema, formToObject(form));
    await setWhatsAppNumber(admin.id, whatsappNumber);
    updateTag(SETTINGS_TAG);
    refresh();
    return {
      ok: true,
      message: whatsappNumber ? `Saved. Orders now go to +${whatsappNumber}.` : "Saved. The site takes no orders now.",
    };
  });
}

/** An admin changes the commission and the delivery fee of new orders. */
export async function saveFeesAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireAdmin();
    await setFees(admin.id, parseInput(feesSchema, formToObject(form)));
    updateTag(SETTINGS_TAG);
    refresh();
    return { ok: true, message: "Saved. New orders use these amounts; earlier orders keep theirs." };
  });
}
