"use server";

import { changeRole, findPerson, restrictPosting } from "@ceyliving/backend/accounts";
import { refresh, updateTag } from "next/cache";
import type { ActionResult, ActionState } from "@/lib/action-result";
import { MS } from "@/lib/config";
import type { ContentStatus, Review } from "@/lib/types";
import {
  moderationSchema,
  officialReplySchema,
  replySchema,
  reportResolutionSchema,
  restrictionSchema,
} from "@/lib/validation/content";
import { roleChangeSchema } from "@/lib/validation/more";
import { mockData } from "@/mocks/db";
import { formToObject, newId, parseInput, requireActor, requireAdmin, runAction, UserError } from "./action-helpers";
import { audit } from "./audit";
import { CATALOGUE_TAG } from "./catalogue";
import { canPost } from "./community";
import { notify } from "./notifications";
import { assertMove, findShopByOwner } from "./shops";

const POST_FLOW: Partial<Record<ContentStatus, readonly ContentStatus[]>> = {
  VISIBLE: ["HIDDEN", "DELETED"],
  HIDDEN: ["VISIBLE", "DELETED"],
};

const productHref = (productId: string, anchor: string) =>
  `/p/${mockData().products.find((p) => p.id === productId)?.slug ?? ""}#${anchor}`;

/** The shop's seller replies to a review, once; saving again changes the reply. */
export async function replyToReviewAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActor();
    if (!canPost(user)) throw new UserError("Your account can’t post right now.");
    const input = parseInput(replySchema, formToObject(form));
    const shop = user.role === "SELLER" ? await findShopByOwner(user.id) : undefined;
    const review = mockData().reviews.find((r) => r.id === input.reviewId && r.status !== "DELETED");
    if (!shop || review?.shopId !== shop.id) throw new UserError("Review not found.");
    Object.assign(review, { sellerReply: input.body, sellerRepliedAt: new Date().toISOString() });
    const href = productHref(review.productId, `review-${review.id}`);
    notify(review.authorId, "review.replied", "The maker replied to your review", href);
    updateTag(CATALOGUE_TAG);
    return { ok: true, message: "Reply posted." };
  });
}

/** Admins hide, restore or delete posts, with a reason. They never edit them. */
export async function moderateAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireAdmin();
    const { targetType, targetId, action, reason } = parseInput(moderationSchema, formToObject(form));
    const { reviews, questions, answers, reports } = mockData();
    const post = { REVIEW: reviews, QUESTION: questions, ANSWER: answers }[targetType].find((p) => p.id === targetId);
    if (!post) throw new UserError("Post not found.");
    const to: ContentStatus = action === "hide" ? "HIDDEN" : action === "restore" ? "VISIBLE" : "DELETED";
    assertMove(POST_FLOW, post.status, to, "post");
    const before = post.status;
    Object.assign(post, { status: to, statusReason: action === "restore" ? undefined : reason });
    if (to === "DELETED") {
      if ("body" in post) post.body = "";
      else
        Object.assign(post, {
          comment: undefined,
          sellerReply: undefined,
          ceylivingReply: undefined,
        } satisfies Partial<Review>);
    }
    if (to !== "VISIBLE") {
      for (const r of reports)
        if (r.targetType === targetType && r.targetId === targetId && r.status === "OPEN")
          Object.assign(r, { status: "RESOLVED", resolvedById: admin.id, resolution: `${action}: ${reason}` });
      const title = `A moderator ${to === "HIDDEN" ? "hid" : "deleted"} one of your posts`;
      notify(post.authorId, `content.${action}`, title, "/account/questions");
    }
    audit(admin.id, `content.${action}`, targetType, targetId, { reason: reason || undefined, before, after: to });
    updateTag(CATALOGUE_TAG);
    refresh();
    return {
      ok: true,
      message: `Post ${action === "hide" ? "hidden" : action === "restore" ? "restored" : "deleted"}.`,
    };
  });
}

/** Answers a question, or replies to a review, as the CeyLiving team. */
export async function officialReplyAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireAdmin();
    const { targetType, targetId, body } = parseInput(officialReplySchema, formToObject(form));
    const { questions, answers, reviews } = mockData();
    if (targetType === "QUESTION") {
      const question = questions.find((q) => q.id === targetId && q.status !== "DELETED");
      if (!question) throw new UserError("Question not found.");
      answers.push({
        id: newId("a"),
        questionId: question.id,
        authorId: admin.id,
        authorRole: "ADMIN",
        body,
        status: "VISIBLE",
        createdAt: new Date().toISOString(),
      });
      const href = productHref(question.productId, `q-${question.id}`);
      notify(question.authorId, "question.answered", "CeyLiving answered your question", href);
    } else {
      const review = reviews.find((r) => r.id === targetId && r.status !== "DELETED");
      if (!review) throw new UserError("Review not found.");
      review.ceylivingReply = body;
    }
    audit(admin.id, "content.official_reply", targetType, targetId);
    updateTag(CATALOGUE_TAG);
    refresh();
    return { ok: true, message: "Reply posted as the CeyLiving team." };
  });
}

/** Stops someone from posting for a while or for good. They can still buy. */
export async function restrictUserAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireAdmin();
    const { userId, action, days = 7, reason } = parseInput(restrictionSchema, formToObject(form));
    const user = await findPerson(userId);
    if (!user) throw new UserError("User not found.");
    if (user.role === "ADMIN") throw new UserError("Admins can’t mute or ban another admin or themselves.");
    const before = { restriction: user.postingRestriction, mutedUntil: user.mutedUntil };
    const after = {
      restriction: action === "lift" ? "NONE" : action === "ban" ? "BANNED" : "MUTED",
      mutedUntil: action === "mute" ? new Date(Date.now() + days * MS.day).toISOString() : undefined,
    } as const;
    await restrictPosting(user.id, {
      postingRestriction: after.restriction,
      mutedUntil: after.mutedUntil,
      restrictionReason: action === "lift" ? undefined : reason,
    });
    const title =
      action === "lift" ? "You can post reviews and questions again" : "Your posting access has been limited";
    notify(user.id, `user.${action}`, title, "/account");
    audit(admin.id, `user.${action}`, "USER", user.id, { reason, before, after });
    refresh();
    const messages = {
      lift: "Posting restored.",
      ban: "User banned from posting.",
      mute: `User muted for ${days} days.`,
    };
    return { ok: true, message: messages[action] };
  });
}

export async function resolveReportAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireAdmin();
    const { reportId, status, reason } = parseInput(reportResolutionSchema, formToObject(form));
    const report = mockData().reports.find((r) => r.id === reportId);
    if (!report) throw new UserError("Report not found.");
    if (report.status !== "OPEN") throw new UserError("This report is already closed.");
    Object.assign(report, { status, resolution: reason, resolvedById: admin.id });
    audit(admin.id, `report.${status.toLowerCase()}`, "REPORT", report.id, { reason });
    refresh();
    return { ok: true, message: "Report closed." };
  });
}

/** Gives a customer admin access. */
export async function changeRoleAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireAdmin();
    const input = parseInput(roleChangeSchema, formToObject(form));
    const user = await findPerson(input.userId);
    if (!user || user.deletedAt) throw new UserError("User not found.");
    if (!(await changeRole(user.id, "CUSTOMER", input.role)))
      throw new UserError("Only customers can be given admin access.");
    notify(user.id, "user.role", "Your account now has admin access", "/admin");
    audit(admin.id, "user.role_changed", "USER", user.id, {
      reason: input.reason,
      before: "CUSTOMER",
      after: input.role,
    });
    refresh();
    return { ok: true, message: "Role changed." };
  });
}
