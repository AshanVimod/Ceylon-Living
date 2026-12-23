"use server";

import * as marketplace from "@ceyliving/backend/marketplace";
import { refresh, updateTag } from "next/cache";
import type { ActionResult, ActionState } from "@/lib/action-result";
import type { User } from "@/lib/types";
import { answerSchema, editReviewSchema, questionSchema, reportSchema, reviewSchema } from "@/lib/validation/content";
import { voteSchema } from "@/lib/validation/more";
import { formToObject, parseInput, requireActor, runAction, UserError } from "./action-helpers";
import { CATALOGUE_TAG } from "./catalogue";
import { canPost } from "./community";

// What people post on the product page.

async function requirePoster(): Promise<User> {
  const user = await requireActor();
  if (!canPost(user)) throw new UserError("Your account can’t post right now. You can still shop as usual.");
  return user;
}

export async function askQuestionAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requirePoster();
    await marketplace.askQuestion(user, parseInput(questionSchema, formToObject(form)));
    refresh();
    return { ok: true, message: "Question sent. The maker will answer here, and we’ll let you know." };
  });
}

export async function answerQuestionAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requirePoster();
    await marketplace.answerQuestion(user, parseInput(answerSchema, formToObject(form)));
    refresh();
    return { ok: true, message: "Answer posted." };
  });
}

export async function createReviewAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requirePoster();
    await marketplace.createReview(user, parseInput(reviewSchema, formToObject(form)));
    updateTag(CATALOGUE_TAG);
    return { ok: true, message: "Thanks! Your review is posted." };
  });
}

export async function editReviewAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requirePoster();
    await marketplace.editReview(user.id, parseInput(editReviewSchema, formToObject(form)));
    updateTag(CATALOGUE_TAG);
    return { ok: true, message: "Review updated." };
  });
}

export async function toggleHelpfulAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActor();
    const { targetType, targetId } = parseInput(voteSchema, formToObject(form));
    const added = await marketplace.toggleHelpful(user.id, targetType, targetId);
    refresh();
    return { ok: true, message: added ? "Marked as helpful." : "Vote removed." };
  });
}

export async function reportAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActor();
    const { hidden } = await marketplace.report(user.id, parseInput(reportSchema, formToObject(form)));
    if (hidden) updateTag(CATALOGUE_TAG);
    refresh();
    return { ok: true, message: "Thanks for reporting. Our team will review it." };
  });
}
