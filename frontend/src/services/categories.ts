import "server-only";
import { listCategories } from "@ceyliving/backend/marketplace";
import { cacheLife, cacheTag } from "next/cache";
import type { Category } from "@/lib/types";
import { CATALOGUE_TAG } from "./catalogue-tag";

export { categoriesWithCounts } from "@ceyliving/backend/marketplace";

/** The categories in the order of the menus. Admins change them on the Categories page. */
export async function getCategories(): Promise<Category[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOGUE_TAG);
  return listCategories();
}

export async function getCategory(slug: string): Promise<Category | undefined> {
  return (await getCategories()).find((c) => c.slug === slug);
}
