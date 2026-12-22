import "server-only";
import { cacheLife } from "next/cache";
import {
  filterAndSort,
  type CatalogueProduct,
  type ProductQuery,
  type RatingSummary,
  type Suggestion,
} from "@/lib/catalogue";
import { categories } from "@/lib/categories";
import type { Shop } from "@/lib/types";
import { mockData } from "@/mocks/db";

// What every visitor may see: active items of active shops, rated by visible reviews only.
// It reads the sample data today; later the same functions will ask the backend.

const activeShops = () =>
  mockData()
    .shops.filter((s) => s.status === "ACTIVE")
    .sort((a, b) => (a.id < b.id ? -1 : 1));

function ratingOf(productId: string): RatingSummary | undefined {
  const reviews = mockData().reviews.filter((r) => r.productId === productId && r.status === "VISIBLE");
  if (!reviews.length) return undefined;
  return { average: reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length, count: reviews.length };
}

function publicProducts(): CatalogueProduct[] {
  const shopNames = new Map(activeShops().map((s) => [s.slug, s.name]));
  return mockData()
    .products.filter((p) => p.status === "ACTIVE" && shopNames.has(p.shopSlug))
    .map((p) => ({ ...p, shopName: shopNames.get(p.shopSlug)!, rating: ratingOf(p.id) }));
}

export async function queryCatalogue(query: ProductQuery) {
  "use cache";
  cacheLife("hours");
  return filterAndSort(publicProducts(), query);
}

export async function getPublicProduct(slug: string): Promise<CatalogueProduct | undefined> {
  return (await queryCatalogue({ slugs: [slug], limit: 1 })).items[0];
}

export async function publicShops(): Promise<Shop[]> {
  "use cache";
  cacheLife("hours");
  return activeShops();
}

export async function productCountByCategory(slug: string): Promise<number> {
  return (await queryCatalogue({ category: slug, limit: 1 })).total;
}

/** Header search suggestions: categories (English or Sinhala name), makers, then items. */
export async function searchSuggestions(q: string, limit: number): Promise<Suggestion[]> {
  const needle = q.normalize("NFC").trim().toLowerCase();
  if (needle.length < 2) return [];
  const fromCategories: Suggestion[] = categories
    .filter((c) => c.name.toLowerCase().includes(needle) || c.sinhala?.includes(needle))
    .map((c) => ({ label: c.name, href: `/c/${c.slug}`, kind: "Category" }));
  const fromShops: Suggestion[] = activeShops()
    .filter((s) => s.name.toLowerCase().includes(needle) || s.craft.toLowerCase().includes(needle))
    .map((s) => ({ label: s.name, href: `/shop/${s.slug}`, kind: "Maker" }));
  const fromProducts: Suggestion[] = filterAndSort(publicProducts(), { q: needle }).items.map((p) => ({
    label: p.title,
    href: `/p/${p.slug}`,
    kind: "Product",
  }));
  return [...fromCategories, ...fromShops, ...fromProducts].slice(0, limit);
}
