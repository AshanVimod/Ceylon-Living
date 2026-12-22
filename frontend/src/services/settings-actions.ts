"use server";

import { refresh, updateTag } from "next/cache";
import type { ActionResult, ActionState } from "@/lib/action-result";
import { settingsSchema } from "@/lib/validation/settings";
import { mockData } from "@/mocks/db";
import { formToObject, parseInput, requireAdmin, runAction } from "./action-helpers";
import { audit } from "./audit";
import { SETTINGS_TAG } from "./settings";

/** An admin changes where customers' orders are sent. */
export async function saveWhatsAppNumberAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireAdmin();
    const { whatsappNumber } = parseInput(settingsSchema, formToObject(form));
    const { settings } = mockData();
    const before = settings.whatsappNumber;
    if (before !== whatsappNumber) {
      settings.whatsappNumber = whatsappNumber;
      audit(admin.id, "settings.whatsapp_number", "SETTINGS", "whatsappNumber", { before, after: whatsappNumber });
    }
    updateTag(SETTINGS_TAG);
    refresh();
    return {
      ok: true,
      message: whatsappNumber ? `Saved. Orders now go to +${whatsappNumber}.` : "Saved. The site takes no orders now.",
    };
  });
}
