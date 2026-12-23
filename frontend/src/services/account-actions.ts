"use server";

import * as accounts from "@ceyliving/backend/accounts";
import { refresh, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionResult, ActionState } from "@/lib/action-result";
import { id } from "@/lib/validation/common";
import { deleteAccountSchema } from "@/lib/validation/more";
import { addressSchema, profileSchema } from "@/lib/validation/profile";
import { mockData } from "@/mocks/db";
import { formToObject, parseInput, requireSignedIn, runAction, UserError } from "./action-helpers";
import { CATALOGUE_TAG } from "./catalogue";
import { browser } from "./session";

const FORMER = "Former customer";
const OPEN_ORDER = ["PENDING_PAYMENT", "NEW", "ACCEPTED", "IN_PROGRESS", "DISPATCHED"];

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

/** Removes the person's details and signs them out. Orders stay, without the name and phone number. */
export async function deleteAccountAction(_: ActionState, form: FormData): Promise<ActionResult> {
  const result = await runAction(async () => {
    const actor = await requireSignedIn();
    parseInput(deleteAccountSchema, formToObject(form));
    const d = mockData();
    if (actor.role === "ADMIN") throw new UserError("Admin accounts can’t be deleted from here. Ask another admin.");
    if (d.shops.some((s) => s.ownerId === actor.id && s.status !== "CLOSED"))
      throw new UserError("Close your shop before deleting your account. Contact us to close it.");
    const orders = d.orders.filter((o) => o.customerId === actor.id);
    if (d.sellerOrders.some((so) => orders.some((o) => o.id === so.orderId) && OPEN_ORDER.includes(so.status)))
      throw new UserError("You have orders on their way. You can delete your account once they’ve been delivered.");

    await accounts.anonymisePerson(actor.id);
    for (const o of orders) o.shippingAddress = { ...o.shippingAddress, recipientName: FORMER, phone: "" };
    for (const post of [...d.reviews, ...d.questions]) if (post.authorId === actor.id) post.authorName = FORMER;
    for (const r of d.customRequests) if (r.customerId === actor.id) r.customerName = FORMER;
    for (const a of d.applications)
      if (a.userId === actor.id)
        Object.assign(a, {
          status: ["PENDING", "NEEDS_CHANGES"].includes(a.status) ? "WITHDRAWN" : a.status,
          applicantName: FORMER,
          phone: "",
          businessRegNo: undefined,
          address: { line1: "", city: "", district: a.address.district },
        });
    d.notifications = d.notifications.filter((n) => n.userId !== actor.id);
    d.helpfulVotes = d.helpfulVotes.filter((v) => v.userId !== actor.id);
    updateTag(CATALOGUE_TAG);
    return { ok: true };
  });
  if (!result.ok) return result;
  await accounts.signOut(browser);
  redirect("/signin?deleted=1");
}
