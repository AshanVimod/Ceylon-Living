"use server";

import * as marketplace from "@ceyliving/backend/marketplace";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionResult, ActionState } from "@/lib/action-result";
import { applicationSchema, decisionSchema } from "@/lib/validation/application";
import { formToObject, parseInput, requireActor, requireAdmin, runAction, UserError } from "./action-helpers";

/** A customer applies to open a shop, or sends the application again after changes. */
export async function submitApplicationAction(_: ActionState, form: FormData): Promise<ActionResult> {
  const result = await runAction(async () => {
    const actor = await requireActor();
    if (actor.role !== "CUSTOMER") throw new UserError("Only customer accounts can apply to open a shop.");
    const raw = formToObject(form);
    const address = Object.fromEntries(
      ["line1", "line2", "city", "district", "postalCode"].map((k) => [k, raw[`address.${k}`]]),
    );
    const { acceptTerms, ...input } = parseInput(applicationSchema, {
      ...raw,
      categorySlugs: form.getAll("categorySlugs").map(String),
      workPhotoIds: form.getAll("workPhotoIds").map(String),
      address,
    });
    void acceptTerms; // required by the schema; the backend keeps the time
    await marketplace.submitApplication(actor.id, input);
    return { ok: true };
  });
  if (result.ok) redirect("/sell/apply/submitted");
  return result;
}

/** An admin decides. Approving makes the person a seller, with a new shop to set up. */
export async function decideApplicationAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireAdmin();
    const status = await marketplace.decideApplication(admin.id, parseInput(decisionSchema, formToObject(form)));
    refresh();
    return {
      ok: true,
      message: `Application ${status === "NEEDS_CHANGES" ? "sent back for changes" : status.toLowerCase()}.`,
    };
  });
}
