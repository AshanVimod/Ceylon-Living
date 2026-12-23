"use server";

import * as marketplace from "@ceyliving/backend/marketplace";
import { refresh, updateTag } from "next/cache";
import type { ActionResult, ActionState } from "@/lib/action-result";
import { id } from "@/lib/validation/common";
import { itemEditSchema, productDecisionSchema, productSchema } from "@/lib/validation/product";
import { payoutSchema, shopDecisionSchema, shopSchema } from "@/lib/validation/shop";
import { formToObject, parseInput, requireActor, requireAdmin, runAction, UserError } from "./action-helpers";
import { CATALOGUE_TAG } from "./catalogue";

// Sellers change their own shop and items; admins approve, suspend and remove. The backend looks up the seller's shop.

export async function updateShopAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const seller = await requireActor();
    const raw = formToObject(form);
    const input = parseInput(shopSchema, {
      ...raw,
      logo: { id: raw["logo.id"], alt: raw["logo.alt"] },
      banner: { id: raw["banner.id"], alt: raw["banner.alt"] },
    });
    const status = await marketplace.updateShop(seller.id, input);
    updateTag(CATALOGUE_TAG);
    return { ok: true, message: status === "ACTIVE" ? "Shop saved. It’s live on CeyLiving." : "Shop saved." };
  });
}

export async function savePayoutAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const seller = await requireActor();
    await marketplace.savePayoutAccount(seller.id, parseInput(payoutSchema, formToObject(form)));
    updateTag(CATALOGUE_TAG); // it can be the last step before a new shop opens
    refresh();
    return { ok: true, message: "Payout details saved." };
  });
}

function readPayload(form: FormData): unknown {
  try {
    return JSON.parse(String(form.get("payload") ?? ""));
  } catch {
    throw new UserError("The form couldn’t be read. Reload the page and try again.");
  }
}

/** Saves a draft or submits the item. New shops wait for approval; others publish at once. */
export async function saveProductAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const seller = await requireActor();
    const intent = form.get("intent") === "submit" ? "submit" : "draft";
    const input = parseInput(productSchema(intent), readPayload(form));
    const productId = form.get("productId") ? parseInput(id, form.get("productId")) : undefined;
    const status = await marketplace.saveItem(seller.id, {
      productId,
      version: productId && String(form.get("version") ?? ""),
      intent,
      input,
    });
    updateTag(CATALOGUE_TAG);
    refresh();
    const messages = {
      DRAFT: "Draft saved.",
      PENDING_REVIEW: "Submitted. We’ll review it shortly; you’ll get a notification.",
      ACTIVE: "Published. It’s on sale now.",
    };
    return { ok: true, message: messages[status as keyof typeof messages] };
  });
}

export async function archiveProductAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const seller = await requireActor();
    const restore = form.get("restore") === "1";
    await marketplace.archiveItem(seller.id, parseInput(id, form.get("productId")), restore);
    updateTag(CATALOGUE_TAG);
    return { ok: true, message: restore ? "Moved back to drafts." : "Archived." };
  });
}

/** An admin corrects a seller's item. The seller gets the reason. */
export async function editProductAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireAdmin();
    const { productId, version, reason } = parseInput(itemEditSchema, formToObject(form));
    const input = parseInput(productSchema("submit"), readPayload(form));
    await marketplace.editItemAsAdmin(admin.id, { productId, version, reason, input });
    updateTag(CATALOGUE_TAG);
    refresh();
    return { ok: true, message: "Saved. The seller has been told." };
  });
}

/** An admin approves, rejects or removes an item. */
export async function decideProductAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireAdmin();
    const title = await marketplace.decideItem(admin.id, parseInput(productDecisionSchema, formToObject(form)));
    updateTag(CATALOGUE_TAG);
    return { ok: true, message: `“${title}” updated.` };
  });
}

/** An admin suspends, reinstates, verifies or closes a shop. */
export async function decideShopAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireAdmin();
    const name = await marketplace.decideShop(admin.id, parseInput(shopDecisionSchema, formToObject(form)));
    updateTag(CATALOGUE_TAG);
    return { ok: true, message: `${name} updated.` };
  });
}
