import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import {
  filterAndSort,
  type CatalogueProduct,
  type LookupProduct,
  type ProductQuery,
  type RatingSummary,
  type Suggestion,
} from "@/lib/catalogue";
import { categories } from "@/lib/categories";
import type { Product, Review, Shop } from "@/lib/types";
import { mockData } from "@/mocks/db";

// What every visitor may see: active items of active shops, rated by visible reviews only.
// It reads the sample data today; later the same functions will ask the backend.

/** Marks everything cached here. Actions that change the catalogue refresh this tag. */
export const CATALOGUE_TAG = "catalogue";

function cached() {
  cacheLife("hours");
  cacheTag(CATALOGUE_TAG);
}

const activeShops = () =>
  mockData()
    .shops.filter((s) => s.status === "ACTIVE")
    .sort((a, b) => (a.id < b.id ? -1 : 1));

const newestFirst = (a: Review, b: Review) => b.createdAt.localeCompare(a.createdAt) || (a.id < b.id ? 1 : -1);

function ratingFrom(reviews: Review[]): RatingSummary | undefined {
  if (!reviews.length) return undefined;
  return { average: reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length, count: reviews.length };
}

const visibleReviews = () => mockData().reviews.filter((r) => r.status === "VISIBLE");

function publicProducts(): CatalogueProduct[] {
  const shopNames = new Map(activeShops().map((s) => [s.slug, s.name]));
  return mockData()
    .products.filter((p) => p.status === "ACTIVE" && shopNames.has(p.shopSlug))
    .map((p) => ({
      ...p,
      shopName: shopNames.get(p.shopSlug)!,
      rating: ratingFrom(visibleReviews().filter((r) => r.productId === p.id)),
    }));
}

/** One page of products. `after` is the `next` value of the page before it. */
export async function queryCatalogue(query: ProductQuery, after?: string) {
  "use cache";
  cached();
  const all = filterAndSort(publicProducts(), { ...query, limit: undefined }).items;
  const start = /^\d{1,6}$/.test(after ?? "") ? Number(after) : 0;
  const end = start + (query.limit ?? all.length);
  return { items: all.slice(start, end), total: all.length, next: end < all.length ? String(end) : undefined };
}

export async function getPublicProduct(slug: string): Promise<CatalogueProduct | undefined> {
  return (await queryCatalogue({ slugs: [slug], limit: 1 })).items[0];
}

export async function publicShops(): Promise<Shop[]> {
  "use cache";
  cached();
  return activeShops();
}

export async function getPublicShop(slug: string): Promise<Shop | undefined> {
  return (await publicShops()).find((s) => s.slug === slug);
}

export async function publicProductsOfShop(shopSlug: string, limit: number, after?: string) {
  return queryCatalogue({ shop: shopSlug, sort: "featured", limit }, after);
}

/** Item count and rating of every shop, for the makers page. */
export async function publicShopStats(): Promise<Record<string, { count: number; rating?: RatingSummary }>> {
  "use cache";
  cached();
  const products = publicProducts();
  return Object.fromEntries(
    activeShops().map((s) => [
      s.slug,
      {
        count: products.filter((p) => p.shopSlug === s.slug).length,
        rating: ratingFrom(visibleReviews().filter((r) => r.shopId === s.id)),
      },
    ]),
  );
}

export async function publicShopRating(shopSlug: string): Promise<RatingSummary | undefined> {
  return (await publicShopStats())[shopSlug]?.rating;
}

/** A shop's newest reviews, with the titles of the items they are about. */
export async function latestReviewsOfShop(
  shopId: string,
  limit: number,
): Promise<{ review: Review; productTitle: string }[]> {
  "use cache";
  cached();
  const titles = new Map(publicProducts().map((p) => [p.id, p.title]));
  return visibleReviews()
    .filter((r) => r.shopId === shopId && titles.has(r.productId))
    .sort(newestFirst)
    .slice(0, limit)
    .map((review) => ({ review, productTitle: titles.get(review.productId)! }));
}

export async function publicReviewsOfProduct(productId: string): Promise<Review[]> {
  "use cache";
  cached();
  return visibleReviews()
    .filter((r) => r.productId === productId)
    .sort(newestFirst);
}

/** Up to `count` items from the same category, then from the same shop, never the item itself. */
export async function relatedProducts(p: Product, count = 4): Promise<CatalogueProduct[]> {
  const [sameCategory, sameShop] = await Promise.all([
    queryCatalogue({ category: p.categorySlug, limit: count + 1 }),
    queryCatalogue({ shop: p.shopSlug, limit: count * 2 + 1 }),
  ]);
  const others = sameShop.items.filter((x) => x.categorySlug !== p.categorySlug);
  return [...sameCategory.items, ...others].filter((x) => x.slug !== p.slug).slice(0, count);
}

export async function publicProductSlugs(): Promise<{ slug: string }[]> {
  return (await queryCatalogue({})).items.map(({ slug }) => ({ slug }));
}

/** generateStaticParams for the product and shop pages. */
export function staticSlugParams<K extends string>(key: K, items: { slug: string }[]): Record<K, string>[] {
  return items.map(({ slug }) => ({ [key]: slug }) as Record<K, string>);
}

/** Short summaries for the cart and recently viewed, in the order asked. Hidden items are left out. */
export async function lookupProducts(slugs: string[]): Promise<LookupProduct[]> {
  if (!slugs.length) return [];
  const [{ items }, shops] = await Promise.all([queryCatalogue({ slugs }), publicShops()]);
  return slugs
    .map((slug) => items.find((p) => p.slug === slug))
    .filter((p): p is CatalogueProduct => Boolean(p))
    .map((p) => {
      const shop = shops.find((s) => s.slug === p.shopSlug)!;
      return {
        slug: p.slug,
        title: p.title,
        image: p.images[0]!,
        type: p.type,
        isCustomizable: p.isCustomizable,
        variants: p.variants,
        customizationLabels: Object.fromEntries(
          (p.customization ?? []).map((f) => [f.key, f.label.replace(" (optional)", "")]),
        ),
        shop: { slug: shop.slug, name: shop.name, dispatchDays: shop.dispatchDays },
      };
    });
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
