import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageTitle } from "@/components/layout/area-shell";
import { StatusBadge } from "@/components/ui/status-badge";
import { ProductForm } from "@/features/seller/product-form";
import { getCategories } from "@/services/categories";
import { requireRole } from "@/services/session";
import { canAdminEdit, findProductById } from "@/services/shops";

export const metadata = { title: "Edit item" };

async function EditItem({ params }: { params: PageProps<"/admin/products/[id]/edit">["params"] }) {
  const { id } = await params;
  await requireRole(["ADMIN"], `/admin/products/${id}/edit`);
  const product = await findProductById(id);
  if (!product || !canAdminEdit(product)) notFound();
  return (
    <>
      <p className="mb-3">
        <Link
          href={`/admin/products?status=${product.status}`}
          className="text-sm font-semibold text-forest underline underline-offset-4"
        >
          All items
        </Link>
      </p>
      <PageTitle
        title={product.title}
        description="Correct a seller’s item. It keeps its status, and the seller gets a message with your reason."
        action={
          <div>
            <StatusBadge status={product.status} />
          </div>
        }
      />
      <ProductForm categories={await getCategories()} product={product} asAdmin />
    </>
  );
}

export default function AdminEditItemPage(props: PageProps<"/admin/products/[id]/edit">) {
  return (
    <Suspense fallback={<div className="skeleton h-96 rounded-lg" aria-busy="true" />}>
      <EditItem params={props.params} />
    </Suspense>
  );
}
