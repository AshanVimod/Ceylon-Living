import "server-only";
import * as marketplace from "@ceyliving/backend/marketplace";
import { cacheLife, cacheTag } from "next/cache";
import { connection } from "next/server";
import type { ProductQuestion, Review, User } from "@/lib/types";
import { CATALOGUE_TAG, publicReviewsOfProduct } from "./catalogue";

// Reviews, questions and "helpful" votes on the product page. Changes are made in community-actions.ts.

export { answersOfQuestions, helpfulCounts, reviewableItems } from "@ceyliving/backend/marketplace";

/** Muted or banned people can still buy and read, but can't post. */
export function canPost(user: User, now = new Date()): boolean {
  if (!user.emailVerified || user.postingRestriction === "BANNED") return false;
  if (user.postingRestriction === "MUTED") return !user.mutedUntil || new Date(user.mutedUntil) <= now;
  return true;
}

export const visibleReviewsOfProduct = publicReviewsOfProduct;

export async function questionsOfProduct(productId: string): Promise<ProductQuestion[]> {
  await connection(); // read again on every visit
  return marketplace.questionsOfProduct(productId);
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
  cacheLife("minutes");
  cacheTag(CATALOGUE_TAG);
  const reviews = await visibleReviewsOfProduct(productId);
  const { counts } = await marketplace.helpfulCounts(
    "REVIEW",
    reviews.map((r) => r.id),
  );
  return byHelpfulness(reviews, counts);
}

export async function reviewEligibility(user: User, productId: string) {
  await connection();
  return marketplace.reviewEligibility(user.id, productId);
}
