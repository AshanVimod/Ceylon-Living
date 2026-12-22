import { currentUser } from "@/services/session";
import {
  byHelpfulness,
  helpfulCounts,
  publicReviewsByHelpfulness,
  visibleReviewsOfProduct,
} from "@/services/community";
import { ReviewList } from "./review-list";

/** Static first paint: reviews sorted by helpfulness, no viewer state. */
export async function ProductReviewsStatic({ productId, shopName }: { productId: string; shopName: string }) {
  return <ReviewList reviews={await publicReviewsByHelpfulness(productId)} shopName={shopName} />;
}

/** The same list with the viewer's votes, streamed in once the session is known. */
export async function ProductReviews({ productId, shopName }: { productId: string; shopName: string }) {
  const user = await currentUser();
  const reviews = await visibleReviewsOfProduct(productId);
  const { counts, mine } = await helpfulCounts(
    "REVIEW",
    reviews.map((r) => r.id),
    user?.id,
  );
  return (
    <ReviewList
      reviews={byHelpfulness(reviews, counts)}
      shopName={shopName}
      helpful={{ counts, mine, viewerId: user?.id }}
    />
  );
}
