import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageTitle } from "@/components/layout/area-shell";
import { categoriesWithCounts } from "@/services/categories";
import { requireRole } from "@/services/session";
import { CategoryForm } from "./category-form";

export const metadata = { title: "Category" };

const NEW = "new";

/** One category to change, or an empty form at /admin/categories/new. */
async function CategoryEditor({ params }: { params: PageProps<"/admin/categories/[slug]">["params"] }) {
  const { slug } = await params;
  await requireRole(["ADMIN"], `/admin/categories/${slug}`);
  const category = (await categoriesWithCounts()).find((c) => c.slug === slug);
  if (!category && slug !== NEW) notFound();
  return (
    <>
      <p className="mb-3">
        <Link href="/admin/categories" className="text-sm font-semibold text-forest underline underline-offset-4">
          All categories
        </Link>
      </p>
      <PageTitle
        title={category?.name ?? "Add a category"}
        description={
          category ? `Page address: /c/${category.slug}. It stays the same when you change the name.` : undefined
        }
      />
      <div className="max-w-2xl">
        <CategoryForm category={category} />
      </div>
    </>
  );
}

export default function AdminCategoryPage(props: PageProps<"/admin/categories/[slug]">) {
  return (
    <Suspense fallback={<div className="skeleton h-96 rounded-lg" aria-busy="true" />}>
      <CategoryEditor params={props.params} />
    </Suspense>
  );
}
