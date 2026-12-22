import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { connection } from "next/server";
import type { OrderItem, ProductAnswer, ProductQuestion, Review, User } from "@/lib/types";
import { mockData } from "@/mocks/db";
import { CATALOGUE_TAG, publicReviewsOfProduct } from "./catalogue";

// Reviews, questions and "helpful" votes on the product page. Changes are made in community-actions.ts.

/** Muted or banned people can still buy and read, but can't post. */
export function canPost(user: User, now = new Date()): boolean {
  if (!user.emailVerified || user.postingRestriction === "BANNED") return false;
  if (user.postingRestriction === "MUTED") return !user.mutedUntil || new Date(user.mutedUntil) <= now;
  return true;
}

export const visibleReviewsOfProduct = publicReviewsOfProduct;

export async function questionsOfProduct(productId: string): Promise<ProductQuestion[]> {
  await connection(); // read again on every visit
  return mockData().questions.filter((q) => q.productId === productId);
}

/** Answers to these questions, oldest first. */
export async function answersOfQuestions(questionIds: string[]): Promise<ProductAnswer[]> {
  return mockData()
    .answers.filter((a) => questionIds.includes(a.questionId))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** Vote counts for many posts, and which of them the viewer voted on. */
export async function helpfulCounts(targetType: "REVIEW" | "QUESTION", ids: string[], viewerId?: string) {
  const counts = new Map<string, number>();
  const mine = new Set<string>();
  for (const v of mockData().helpfulVotes) {
    if (v.targetType !== targetType || !ids.includes(v.targetId)) continue;
    counts.set(v.targetId, (counts.get(v.targetId) ?? 0) + 1);
    if (v.userId === viewerId) mine.add(v.targetId);
  }
  return { counts, mine };
}

/** Most helpful first, then newest. */
export function byHelpfulness<T extends { id: string; createdAt: string }>(
  items: T[],
  counts: Map<string, number>,
): T[] {
  return [...items].sort(
    (a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0) || b.createdAt.localeCompare(a.createdAt),
  );
}

/** What everyone sees before we know who is viewing. */
export async function publicReviewsByHelpfulness(productId: string): Promise<Review[]> {
  "use cache";
  cacheLife("hours");
  cacheTag(CATALOGUE_TAG);
  const reviews = await visibleReviewsOfProduct(productId);
  const { counts } = await helpfulCounts(
    "REVIEW",
    reviews.map((r) => r.id),
  );
  return byHelpfulness(reviews, counts);
}

/** Things this person bought and received but hasn't reviewed. */
export function reviewableItems(userId: string): OrderItem[] {
  const { orders, sellerOrders, orderItems, reviews } = mockData();
  const mine = new Set(orders.filter((o) => o.customerId === userId).map((o) => o.id));
  const delivered = new Set(
    sellerOrders.filter((so) => mine.has(so.orderId) && so.status === "COMPLETED").map((so) => so.id),
  );
  return orderItems.filter((i) => delivered.has(i.sellerOrderId) && !reviews.some((r) => r.orderItemId === i.id));
}

export type ReviewEligibility = { canReview: true; orderItemId: string } | { canReview: false; reason: string };

export async function reviewEligibility(user: User, productId: string): Promise<ReviewEligibility> {
  await connection();
  const { products, shops, reviews } = mockData();
  const product = products.find((p) => p.id === productId);
  if (shops.find((s) => s.slug === product?.shopSlug)?.ownerId === user.id)
    return { canReview: false, reason: "You can’t review items from your own shop." };
  const item = reviewableItems(user.id).find((i) => i.productId === productId);
  if (item) return { canReview: true, orderItemId: item.id };
  return reviews.some((r) => r.authorId === user.id && r.productId === productId)
    ? { canReview: false, reason: "You’ve reviewed this item. Thank you." }
    : { canReview: false, reason: "Only customers who received this item can review it." };
}
