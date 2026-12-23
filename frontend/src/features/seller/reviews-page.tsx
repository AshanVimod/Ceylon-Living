import { Suspense } from "react";
import { EmptyState, PageTitle } from "@/components/layout/area-shell";
import { Rating } from "@/features/product/rating";
import { formatDate } from "@/lib/format";
import { reviewsOfShop } from "@/services/moderation";
import { productsOfShop, sellerContext } from "@/services/shops";
import { ReplyForm } from "./reply-form";

export const metadata = { title: "Reviews" };

async function Reviews() {
  const { shop } = await sellerContext("/seller/reviews");
  const reviews = (await reviewsOfShop(shop.id)).filter((r) => r.status === "VISIBLE");
  if (!reviews.length)
    return <EmptyState title="No reviews yet" text="Reviews from customers who received your items appear here." />;
  const unreplied = reviews.filter((r) => !r.sellerReply);
  const ordered = [...unreplied, ...reviews.filter((r) => r.sellerReply)];
  const titles = new Map((await productsOfShop(shop)).map((p) => [p.id, p.title]));
  return (
    <ul className="space-y-4">
      {ordered.map((r) => (
        <li key={r.id} className="rounded-lg border border-line bg-paper-raised p-5">
          <Rating average={r.rating} size={14} />
          <p className="mt-2 text-sm text-ink-soft">
            {r.authorName} on {titles.get(r.productId) ?? "an item"}, {formatDate(r.createdAt)}
          </p>
          {r.comment ? (
            <p className="mt-2 max-w-prose whitespace-pre-line [overflow-wrap:anywhere]">{r.comment}</p>
          ) : null}
          {r.sellerReply ? (
            <p className="mt-3 max-w-prose whitespace-pre-line border-l-2 border-forest pl-4 text-ink-soft [overflow-wrap:anywhere]">
              <span className="font-semibold text-ink">Your reply:</span> {r.sellerReply}
            </p>
          ) : null}
          <details className="mt-4" open={!r.sellerReply}>
            <summary className="cursor-pointer font-semibold text-forest">
              {r.sellerReply ? "Edit your reply" : "Reply"}
            </summary>
            <div className="mt-3">
              <ReplyForm reviewId={r.id} existing={r.sellerReply} />
            </div>
          </details>
        </li>
      ))}
    </ul>
  );
}

export default function SellerReviewsPage() {
  return (
    <>
      <PageTitle
        title="Reviews"
        description="You can reply once to each review. You can’t change or remove what customers wrote."
      />
      <Suspense fallback={<div className="skeleton h-64 rounded-lg" aria-busy="true" />}>
        <Reviews />
      </Suspense>
    </>
  );
}
