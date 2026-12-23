import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { PageTitle } from "@/components/layout/area-shell";
import { photoUrl } from "@/lib/format";
import { categoriesWithCounts } from "@/services/categories";
import { moveCategoryAction } from "@/services/category-actions";
import { requireRole } from "@/services/session";
import { DeleteCategoryButton } from "./category-form";

export const metadata = { title: "Categories" };

const buttonClass =
  "inline-flex h-11 items-center rounded-full border border-ink/25 px-5 text-sm font-semibold hover:border-ink disabled:opacity-40";

function MoveButton({ slug, name, direction, disabled }: Record<"slug" | "name", string> & MoveProps) {
  return (
    <form action={moveCategoryAction}>
      <input type="hidden" name="slug" value={slug} />
      <button
        name="direction"
        value={direction}
        disabled={disabled}
        aria-label={`Move ${name} ${direction}`}
        className={`${buttonClass} px-4`}
      >
        {direction === "up" ? "↑" : "↓"}
      </button>
    </form>
  );
}
interface MoveProps {
  direction: "up" | "down";
  disabled: boolean;
}

async function Categories() {
  await requireRole(["ADMIN"], "/admin/categories");
  const all = await categoriesWithCounts();
  return (
    <>
      <p className="mb-8">
        <Link
          href="/admin/categories/new"
          className="inline-flex h-12 items-center rounded-full bg-forest px-7 font-semibold text-paper hover:bg-forest-deep"
        >
          Add a category
        </Link>
      </p>
      {(["TRADITIONAL", "MODERN"] as const).map((group) => {
        const list = all.filter((c) => c.group === group);
        return (
          <section key={group} className="mb-10">
            <h2 className="mb-4 text-2xl">{group === "TRADITIONAL" ? "Traditional crafts" : "Modern design"}</h2>
            {list.length ? (
              <ul className="divide-y divide-line rounded-lg border border-line bg-paper-raised">
                {list.map((c, i) => (
                  <li key={c.slug} className="flex flex-wrap items-center gap-4 p-4">
                    <div className="relative size-14 shrink-0 overflow-hidden rounded-sm bg-sage">
                      <Image src={photoUrl(c.photo.id)} alt="" fill sizes="56px" className="object-cover" />
                    </div>
                    <div className="min-w-40 flex-1">
                      <Link href={`/c/${c.slug}`} className="font-semibold underline-offset-4 hover:underline">
                        {c.name}
                      </Link>
                      <span className="block text-sm text-ink-soft">
                        {c.items} {c.items === 1 ? "item" : "items"}
                        {c.subcategories.length ? `, ${c.subcategories.join(", ")}` : ""}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <MoveButton slug={c.slug} name={c.name} direction="up" disabled={i === 0} />
                      <MoveButton slug={c.slug} name={c.name} direction="down" disabled={i === list.length - 1} />
                      <Link href={`/admin/categories/${c.slug}`} className={buttonClass}>
                        Edit
                      </Link>
                      <DeleteCategoryButton
                        category={{ slug: c.slug, name: c.name }}
                        items={c.items}
                        others={all.filter((o) => o.slug !== c.slug).map(({ slug, name }) => ({ slug, name }))}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-ink-soft">No categories in this group.</p>
            )}
          </section>
        );
      })}
    </>
  );
}

export default function AdminCategoriesPage() {
  return (
    <>
      <PageTitle
        title="Categories"
        description="The menus, filters and seller forms follow this list and this order. Every change is recorded in the audit log."
      />
      <Suspense fallback={<div className="skeleton h-96 rounded-lg" aria-busy="true" />}>
        <Categories />
      </Suspense>
    </>
  );
}
