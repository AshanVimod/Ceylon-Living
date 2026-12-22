"use server";

import { refresh, updateTag } from "next/cache";
import type { ActionResult, ActionState } from "@/lib/action-result";
import { REVIEW_EDIT_DAYS } from "@/lib/config";
import type { ReportTargetType, User } from "@/lib/types";
import { answerSchema, editReviewSchema, questionSchema, reportSchema, reviewSchema } from "@/lib/validation/content";
import { voteSchema } from "@/lib/validation/more";
import { mockData } from "@/mocks/db";
import { formToObject, newId, parseInput, requireActor, runAction, UserError } from "./action-helpers";
import { CATALOGUE_TAG } from "./catalogue";
import { canPost, reviewableItems } from "./community";

// What people post on the product page. Limits on how often someone may post come with the backend.

async function requirePoster(): Promise<User> {
  const user = await requireActor();
  if (!canPost(user)) throw new UserError("Your account can’t post right now. You can still shop as usual.");
  return user;
}

export async function askQuestionAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requirePoster();
    const input = parseInput(questionSchema, formToObject(form));
    const data = mockData();
    const product = data.products.find((p) => p.id === input.productId && p.status === "ACTIVE");
    const shop = data.shops.find((s) => s.slug === product?.shopSlug && s.status === "ACTIVE");
    if (!product || !shop) throw new UserError("This item isn’t available.");
    if (shop.ownerId === user.id) throw new UserError("You can’t ask questions about your own items.");
    data.questions.push({
      id: newId("q"),
      productId: product.id,
      shopId: shop.id,
      authorId: user.id,
      authorName: user.name,
      body: input.body,
      status: "VISIBLE",
      createdAt: new Date().toISOString(),
    });
    refresh();
    return { ok: true, message: "Question sent. The maker will answer here, and we’ll let you know." };
  });
}

export async function answerQuestionAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requirePoster();
    const input = parseInput(answerSchema, formToObject(form));
    const data = mockData();
    const question = data.questions.find((q) => q.id === input.questionId && q.status !== "DELETED");
    const ownsShop = data.shops.some((s) => s.id === question?.shopId && s.ownerId === user.id);
    if (!question || !(ownsShop || user.role === "ADMIN")) throw new UserError("Question not found.");
    data.answers.push({
      id: newId("a"),
      questionId: question.id,
      authorId: user.id,
      authorRole: user.role === "ADMIN" ? "ADMIN" : "SELLER",
      body: input.body,
      status: "VISIBLE",
      createdAt: new Date().toISOString(),
    });
    refresh();
    return { ok: true, message: "Answer posted." };
  });
}

export async function createReviewAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requirePoster();
    const input = parseInput(reviewSchema, formToObject(form));
    const data = mockData();
    const item = reviewableItems(user.id).find((i) => i.id === input.orderItemId);
    const shopId = data.sellerOrders.find((so) => so.id === item?.sellerOrderId)?.shopId;
    if (!item || !shopId) throw new UserError("You can review an item once, after you receive it.");
    data.reviews.push({
      id: newId("review"),
      productId: item.productId,
      shopId,
      orderItemId: item.id,
      authorId: user.id,
      authorName: user.name,
      rating: input.rating,
      comment: input.comment,
      status: "VISIBLE",
      createdAt: new Date().toISOString(),
    });
    updateTag(CATALOGUE_TAG);
    return { ok: true, message: "Thanks! Your review is posted." };
  });
}

export async function editReviewAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requirePoster();
    const input = parseInput(editReviewSchema, formToObject(form));
    const review = mockData().reviews.find((r) => r.id === input.reviewId);
    if (!review || review.authorId !== user.id || review.status === "DELETED") throw new UserError("Review not found.");
    if (Date.now() - Date.parse(review.createdAt) > REVIEW_EDIT_DAYS * 86_400_000)
      throw new UserError(`Reviews can be edited for ${REVIEW_EDIT_DAYS} days after posting.`);
    Object.assign(review, { rating: input.rating, comment: input.comment, editedAt: new Date().toISOString() });
    updateTag(CATALOGUE_TAG);
    return { ok: true, message: "Review updated." };
  });
}

export async function toggleHelpfulAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActor();
    const { targetType, targetId } = parseInput(voteSchema, formToObject(form));
    const data = mockData();
    const post = (targetType === "REVIEW" ? data.reviews : data.questions).find((p) => p.id === targetId);
    if (!post || post.status !== "VISIBLE") throw new UserError("That post isn’t available.");
    if (post.authorId === user.id) throw new UserError("You can’t vote on your own post.");
    const vote = data.helpfulVotes.findIndex(
      (v) => v.userId === user.id && v.targetType === targetType && v.targetId === targetId,
    );
    if (vote >= 0) data.helpfulVotes.splice(vote, 1);
    else data.helpfulVotes.push({ userId: user.id, targetType, targetId, createdAt: new Date().toISOString() });
    refresh();
    return { ok: true, message: vote >= 0 ? "Vote removed." : "Marked as helpful." };
  });
}

export async function reportAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireActor();
    const input = parseInput(reportSchema, formToObject(form));
    if (!canBeReported(input.targetType, input.targetId)) throw new UserError("That content isn’t available any more.");
    const { reports } = mockData();
    if (reports.some((r) => r.reporterId === user.id && r.targetId === input.targetId && r.status === "OPEN"))
      throw new UserError("You’ve already reported this. We’ll look at it soon.");
    reports.push({
      id: newId("report"),
      reporterId: user.id,
      ...input,
      status: "OPEN",
      createdAt: new Date().toISOString(),
    });
    refresh();
    return { ok: true, message: "Thanks for reporting. Our team will review it." };
  });
}

function canBeReported(type: ReportTargetType, id: string): boolean {
  const { products, shops, reviews, questions, answers } = mockData();
  const lists = { PRODUCT: products, SHOP: shops, REVIEW: reviews, QUESTION: questions, ANSWER: answers };
  return (lists[type] as { id: string; status: string }[]).some(
    (x) => x.id === id && (x.status === "ACTIVE" || x.status === "VISIBLE"),
  );
}
