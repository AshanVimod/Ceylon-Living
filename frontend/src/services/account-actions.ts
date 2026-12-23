"use server";

import * as accounts from "@ceyliving/backend/accounts";
import { deleteMyAccount } from "@ceyliving/backend/marketplace";
import { refresh, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionResult, ActionState } from "@/lib/action-result";
import { id } from "@/lib/validation/common";
import { deleteAccountSchema } from "@/lib/validation/more";
import { addressSchema, profileSchema } from "@/lib/validation/profile";
import { formToObject, parseInput, requireSignedIn, runAction } from "./action-helpers";
import { CATALOGUE_TAG } from "./catalogue";
import { browser } from "./session";

export async function updateProfileAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireSignedIn();
    await accounts.updateProfile(actor.id, parseInput(profileSchema, formToObject(form)));
    refresh();
    return { ok: true, message: "Your details are saved." };
  });
}

export async function addAddressAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireSignedIn();
    await accounts.addAddress(actor.id, parseInput(addressSchema, formToObject(form)));
    refresh();
    return { ok: true, message: "Address saved." };
  });
}

export async function deleteAddressAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireSignedIn();
    await accounts.deleteAddress(actor.id, parseInput(id, form.get("addressId")));
    refresh();
    return { ok: true, message: "Address deleted." };
  });
}

/** Removes the person's details and signs them out. Orders stay, without the name, address and phone number. */
export async function deleteAccountAction(_: ActionState, form: FormData): Promise<ActionResult> {
  const result = await runAction(async () => {
    const actor = await requireSignedIn();
    parseInput(deleteAccountSchema, formToObject(form));
    await deleteMyAccount(actor);
    updateTag(CATALOGUE_TAG);
    return { ok: true };
  });
  if (!result.ok) return result;
  await accounts.signOut(browser);
  redirect("/signin?deleted=1");
}
