import { Suspense } from "react";
import { PageTitle } from "@/components/layout/area-shell";
import { APPROVED_ITEMS_FOR_AUTOPUBLISH } from "@/lib/config";
import { getCategories } from "@/services/categories";
import { approvedCount, sellerContext } from "@/services/shops";
import { ProductForm } from "./product-form";

export const metadata = { title: "Add an item" };

async function NewProduct() {
  const { shop } = await sellerContext("/seller/products/new");
  if (shop.status === "CLOSED") return <p className="text-ink-soft">This shop is closed.</p>;
  const approved = await approvedCount(shop);
  return (
    <>
      <p className="mb-6 rounded-md bg-sage px-4 py-3 text-[0.95rem]">
        {approved >= APPROVED_ITEMS_FOR_AUTOPUBLISH
          ? "Submitted items go on sale straight away."
          : `Your first ${APPROVED_ITEMS_FOR_AUTOPUBLISH} items are checked by our team before they go on sale (${approved} approved so far).`}
      </p>
      <ProductForm categories={await getCategories()} />
    </>
  );
}

export default function NewProductPage() {
  return (
    <>
      <PageTitle title="Add an item" />
      <Suspense fallback={<div className="skeleton h-96 rounded-lg" aria-busy="true" />}>
        <NewProduct />
      </Suspense>
    </>
  );
}
