"use server";

import * as marketplace from "@ceyliving/backend/marketplace";
import { refresh, updateTag } from "next/cache";
import type { ActionResult, ActionState } from "@/lib/action-result";
import {
  moderationSchema,
  officialReplySchema,
  replySchema,
  reportResolutionSchema,
  restrictionSchema,
} from "@/lib/validation/content";
import { roleChangeSchema } from "@/lib/validation/more";
import { formToObject, parseInput, requireActor, requireAdmin, runAction, UserError } from "./action-helpers";
import { CATALOGUE_TAG } from "./catalogue";
import { canPost } from "./community";

/** The shop's seller replies to a review, once; saving again changes the reply. */
export async function replyToReviewAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActor();
    if (!canPost(user)) throw new UserError("Your account can’t post right now.");
    await marketplace.replyToReview(user.id, parseInput(replySchema, formToObject(form)));
    updateTag(CATALOGUE_TAG);
    return { ok: true, message: "Reply posted." };
  });
}

/** Admins hide, restore or delete posts, with a reason. They never edit them. */
export async function moderateAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireAdmin();
    const input = parseInput(moderationSchema, formToObject(form));
    await marketplace.moderate(admin.id, input);
    updateTag(CATALOGUE_TAG);
    refresh();
    return { ok: true, message: `Post ${{ hide: "hidden", restore: "restored", delete: "deleted" }[input.action]}.` };
  });
}

/** Answers a question, or replies to a review, as the CeyLiving team. */
export async function officialReplyAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireAdmin();
    await marketplace.officialReply(admin.id, parseInput(officialReplySchema, formToObject(form)));
    updateTag(CATALOGUE_TAG);
    refresh();
    return { ok: true, message: "Reply posted as the CeyLiving team." };
  });
}

/** Stops someone from posting for a while or for good. They can still buy. */
export async function restrictUserAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireAdmin();
    const { days = 7, ...input } = parseInput(restrictionSchema, formToObject(form));
    await marketplace.restrictPerson(admin.id, { ...input, days });
    refresh();
    const messages = {
      lift: "Posting restored.",
      ban: "User banned from posting.",
      mute: `User muted for ${days} days.`,
    };
    return { ok: true, message: messages[input.action] };
  });
}

export async function resolveReportAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireAdmin();
    await marketplace.closeReport(admin.id, parseInput(reportResolutionSchema, formToObject(form)));
    refresh();
    return { ok: true, message: "Report closed." };
  });
}

/** Gives a customer admin access, or takes it away. */
export async function changeRoleAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireAdmin();
    const { userId, role, reason } = parseInput(roleChangeSchema, formToObject(form));
    if (role === "ADMIN") await marketplace.makeAdmin(admin.id, userId, reason);
    else await marketplace.removeAdmin(admin.id, userId, reason);
    refresh();
    return { ok: true, message: role === "ADMIN" ? "This person is an admin now." : "Admin access removed." };
  });
}
