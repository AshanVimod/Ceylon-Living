import { database, newId, transaction } from "../database/client";
import type { VoteTargetType } from "../database/generated/client";
import { UserError } from "../errors";
import { REVIEW_EDIT_DAYS, MS } from "../rules";
import { limitUse } from "../security/attempts";
import { isDuplicate } from "./flow";
import { notify } from "./messages";
import { plain, toOrderItem } from "./rows";

// Reviews, questions, answers and "helpful" votes. The caller has checked that the person may post.

interface Poster {
  id: string;
  name: string;
}

const newestFirst = [{ createdAt: "desc" as const }, { id: "asc" as const }];

export async function reviewsByAuthor(authorId: string) {
  return plain(await database().review.findMany({ where: { authorId }, orderBy: newestFirst }));
}

export async function reviewsOfShop(shopId: string) {
  return plain(await database().review.findMany({ where: { shopId }, orderBy: newestFirst }));
}

export async function questionsByAuthor(authorId: string) {
  const rows = await database().productQuestion.findMany({
    where: { authorId, status: { not: "DELETED" } },
    orderBy: newestFirst,
    include: { product: { select: { slug: true, title: true } } },
  });
  return plain(rows);
}

export async function questionsOfShop(shopId: string) {
  return plain(await database().productQuestion.findMany({ where: { shopId }, orderBy: newestFirst }));
}

export async function questionsOfProduct(productId: string) {
  return plain(await database().productQuestion.findMany({ where: { productId }, orderBy: { createdAt: "asc" } }));
}

/** Answers to these questions, oldest first. */
export async function answersOfQuestions(questionIds: string[]) {
  const where = { questionId: { in: questionIds } };
  return plain(await database().productAnswer.findMany({ where, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }));
}

/** Vote counts for many posts, and which of them the viewer voted on. */
export async function helpfulCounts(targetType: VoteTargetType, ids: string[], viewerId?: string) {
  const where = { targetType, targetId: { in: ids } };
  const [counts, mine] = await Promise.all([
    database().helpfulVote.groupBy({ by: ["targetId"], where, _count: true }),
    viewerId ? database().helpfulVote.findMany({ where: { ...where, userId: viewerId } }) : [],
  ]);
  return {
    counts: new Map(counts.map((c) => [c.targetId, c._count])),
    mine: new Set(mine.map((v) => v.targetId)),
  };
}

/** Things this person bought and received but hasn't reviewed. */
export async function reviewableItems(customerId: string, productId?: string) {
  const rows = await database().orderItem.findMany({
    where: { productId, review: null, sellerOrder: { status: "COMPLETED", order: { customerId } } },
    orderBy: { id: "asc" },
  });
  return rows.map(toOrderItem);
}

export type ReviewEligibility = { canReview: true; orderItemId: string } | { canReview: false; reason: string };

export async function reviewEligibility(userId: string, productId: string): Promise<ReviewEligibility> {
  const db = database();
  if (await db.product.count({ where: { id: productId, shop: { ownerId: userId } } }))
    return { canReview: false, reason: "You can’t review items from your own shop." };
  const [item] = await reviewableItems(userId, productId);
  if (item) return { canReview: true, orderItemId: item.id };
  return (await db.review.count({ where: { authorId: userId, productId } }))
    ? { canReview: false, reason: "You’ve reviewed this item. Thank you." }
    : { canReview: false, reason: "Only customers who received this item can review it." };
}

export async function askQuestion(asker: Poster, input: { productId: string; body: string }): Promise<void> {
  const product = await database().product.findFirst({
    where: { id: input.productId, status: "ACTIVE", shop: { status: "ACTIVE" } },
    include: { shop: true },
  });
  if (!product) throw new UserError("This item isn’t available.");
  if (product.shop.ownerId === asker.id) throw new UserError("You can’t ask questions about your own items.");
  await limitUse("question", asker.id);
  await transaction(async (tx) => {
    await tx.productQuestion.create({
      data: {
        id: newId("q"),
        productId: product.id,
        shopId: product.shopId,
        authorId: asker.id,
        authorName: asker.name,
        body: input.body,
      },
    });
    await notify(tx, product.shop.ownerId, {
      type: "question.asked",
      title: `New question about ${product.title}`,
      href: "/seller/questions",
    });
  });
}

/** An answer from the shop's seller, or from the CeyLiving team. */
export async function answerQuestion(
  author: { id: string; role: string },
  input: { questionId: string; body: string },
): Promise<void> {
  const question = await database().productQuestion.findFirst({
    where: { id: input.questionId, status: { not: "DELETED" } },
    include: { shop: true, product: true },
  });
  const isTeam = author.role === "ADMIN";
  if (!question || !(isTeam || question.shop.ownerId === author.id)) throw new UserError("Question not found.");
  await limitUse("answer", author.id);
  await transaction(async (tx) => {
    await tx.productAnswer.create({
      data: {
        id: newId("a"),
        questionId: question.id,
        authorId: author.id,
        authorRole: isTeam ? "ADMIN" : "SELLER",
        body: input.body,
      },
    });
    await notify(tx, question.authorId, {
      type: "question.answered",
      title: `${isTeam ? "CeyLiving" : question.shop.name} answered your question`,
      href: `/p/${question.product.slug}#q-${question.id}`,
    });
  });
}

/** Only for an item the person received, once. */
export async function createReview(
  author: Poster,
  input: { orderItemId: string; rating: number; comment?: string },
): Promise<void> {
  const once = "You can review an item once, after you receive it.";
  const item = await database().orderItem.findFirst({
    where: {
      id: input.orderItemId,
      review: null,
      sellerOrder: { status: "COMPLETED", order: { customerId: author.id }, shop: { ownerId: { not: author.id } } },
    },
    include: { sellerOrder: { include: { shop: true } } },
  });
  if (!item) throw new UserError(once);
  await limitUse("review", author.id);
  try {
    await transaction(async (tx) => {
      await tx.review.create({
        data: {
          id: newId("review"),
          productId: item.productId,
          shopId: item.sellerOrder.shopId,
          orderItemId: item.id,
          authorId: author.id,
          authorName: author.name,
          rating: input.rating,
          comment: input.comment,
        },
      });
      await notify(tx, item.sellerOrder.shop.ownerId, {
        type: "review.created",
        title: `New review of ${item.productTitle}`,
        href: "/seller/reviews",
      });
    });
  } catch (error) {
    if (isDuplicate(error)) throw new UserError(once);
    throw error;
  }
}

export async function editReview(
  authorId: string,
  input: { reviewId: string; rating: number; comment?: string },
): Promise<void> {
  const where = { id: input.reviewId, authorId, status: { not: "DELETED" as const } };
  const review = await database().review.findFirst({ where });
  if (!review) throw new UserError("Review not found.");
  if (Date.now() - review.createdAt.getTime() > REVIEW_EDIT_DAYS * MS.day)
    throw new UserError(`Reviews can be edited for ${REVIEW_EDIT_DAYS} days after posting.`);
  await database().review.updateMany({
    where,
    data: { rating: input.rating, comment: input.comment ?? null, editedAt: new Date() },
  });
}

/** The shop's seller replies to a review. Saving again changes the reply. */
export async function replyToReview(sellerId: string, input: { reviewId: string; body: string }): Promise<void> {
  await transaction(async (tx) => {
    const review = await tx.review.findFirst({
      where: { id: input.reviewId, status: { not: "DELETED" }, shop: { ownerId: sellerId, status: { not: "CLOSED" } } },
      include: { product: true },
    });
    if (!review) throw new UserError("Review not found.");
    await tx.review.update({
      where: { id: review.id },
      data: { sellerReply: input.body, sellerRepliedAt: new Date() },
    });
    if (!review.sellerReply)
      await notify(tx, review.authorId, {
        type: "review.replied",
        title: "The maker replied to your review",
        href: `/p/${review.product.slug}#review-${review.id}`,
      });
  });
}

/** Adds the person's vote, or takes it back. True when it was added. */
export async function toggleHelpful(userId: string, targetType: VoteTargetType, targetId: string): Promise<boolean> {
  const db = database();
  const where = { id: targetId, status: "VISIBLE" as const };
  const post = await (targetType === "REVIEW"
    ? db.review.findFirst({ where })
    : db.productQuestion.findFirst({ where }));
  if (!post) throw new UserError("That post isn’t available.");
  if (post.authorId === userId) throw new UserError("You can’t vote on your own post.");
  await limitUse("vote", userId);
  const vote = { userId, targetType, targetId };
  if ((await db.helpfulVote.deleteMany({ where: vote })).count) return false;
  await db.helpfulVote.createMany({ data: vote, skipDuplicates: true });
  return true;
}
