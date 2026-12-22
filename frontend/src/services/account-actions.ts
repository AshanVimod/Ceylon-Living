"use server";

import { refresh, updateTag } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { ActionResult, ActionState } from "@/lib/action-result";
import { id } from "@/lib/validation/common";
import { deleteAccountSchema } from "@/lib/validation/more";
import { addressSchema, profileSchema } from "@/lib/validation/profile";
import { mockData } from "@/mocks/db";
import { formToObject, newId, parseInput, requireActor, runAction, UserError } from "./action-helpers";
import { CATALOGUE_TAG } from "./catalogue";
import { DEMO_USER_COOKIE } from "./session";

const MAX_ADDRESSES = 5;
const FORMER = "Former customer";
const OPEN_ORDER = ["PENDING_PAYMENT", "NEW", "ACCEPTED", "IN_PROGRESS", "DISPATCHED"];

export async function updateProfileAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActor();
    const { name, phone } = parseInput(profileSchema, formToObject(form));
    Object.assign(
      mockData().users.find((u) => u.id === actor.id)!,
      { name, phone },
    );
    refresh();
    return { ok: true, message: "Your details are saved." };
  });
}

export async function addAddressAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActor();
    const input = parseInput(addressSchema, formToObject(form));
    const { addresses } = mockData();
    if (addresses.filter((a) => a.userId === actor.id).length >= MAX_ADDRESSES)
      throw new UserError(`You can save up to ${MAX_ADDRESSES} addresses. Delete one first.`);
    addresses.push({ id: newId("addr"), userId: actor.id, ...input });
    refresh();
    return { ok: true, message: "Address saved." };
  });
}

export async function deleteAddressAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireActor();
    const addressId = parseInput(id, form.get("addressId"));
    const { addresses } = mockData();
    const at = addresses.findIndex((a) => a.id === addressId && a.userId === actor.id);
    if (at < 0) throw new UserError("We couldn’t find that address.");
    addresses.splice(at, 1);
    refresh();
    return { ok: true, message: "Address deleted." };
  });
}

/** Removes the person's details and signs them out. Orders stay, without the name and phone number. */
export async function deleteAccountAction(_: ActionState, form: FormData): Promise<ActionResult> {
  const result = await runAction(async () => {
    const actor = await requireActor();
    parseInput(deleteAccountSchema, formToObject(form));
    const d = mockData();
    if (actor.role === "ADMIN") throw new UserError("Admin accounts can’t be deleted from here. Ask another admin.");
    if (d.shops.some((s) => s.ownerId === actor.id && s.status !== "CLOSED"))
      throw new UserError("Close your shop before deleting your account. Contact us to close it.");
    const orders = d.orders.filter((o) => o.customerId === actor.id);
    if (d.sellerOrders.some((so) => orders.some((o) => o.id === so.orderId) && OPEN_ORDER.includes(so.status)))
      throw new UserError("You have orders on their way. You can delete your account once they’ve been delivered.");

    const user = d.users.find((u) => u.id === actor.id)!;
    Object.assign(user, {
      name: FORMER,
      email: `deleted-${user.id}@invalid`,
      phone: undefined,
      deletedAt: new Date().toISOString(),
    });
    for (const o of orders) o.shippingAddress = { ...o.shippingAddress, recipientName: FORMER, phone: "" };
    for (const post of [...d.reviews, ...d.questions]) if (post.authorId === user.id) post.authorName = FORMER;
    for (const r of d.customRequests) if (r.customerId === user.id) r.customerName = FORMER;
    for (const a of d.applications)
      if (a.userId === user.id)
        Object.assign(a, {
          status: ["PENDING", "NEEDS_CHANGES"].includes(a.status) ? "WITHDRAWN" : a.status,
          applicantName: FORMER,
          phone: "",
          businessRegNo: undefined,
          address: { line1: "", city: "", district: a.address.district },
        });
    d.addresses = d.addresses.filter((a) => a.userId !== user.id);
    d.notifications = d.notifications.filter((n) => n.userId !== user.id);
    d.helpfulVotes = d.helpfulVotes.filter((v) => v.userId !== user.id);
    updateTag(CATALOGUE_TAG);
    return { ok: true };
  });
  if (!result.ok) return result;
  (await cookies()).delete(DEMO_USER_COOKIE);
  redirect("/signin?deleted=1");
}
