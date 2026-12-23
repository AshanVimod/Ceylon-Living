import "server-only";
import * as marketplace from "@ceyliving/backend/marketplace";
import { cacheLife, cacheTag } from "next/cache";
import {
  filterAndSort,
  isNew,
  type CatalogueProduct,
  type LookupProduct,
  type ProductQuery,
  type RatingSummary,
  type Suggestion,
} from "@/lib/catalogue";
import { categories } from "@/lib/categories";
import type { Product, Review, Shop } from "@/lib/types";

// What every visitor may see: active items of active shops, rated by visible reviews only. The backend picks them;
// this file keeps them ready for a short while, so most visits don't need the database.

/** Marks everything cached here. Actions that change the catalogue refresh this tag. */
export const CATALOGUE_TAG = "catalogue";

/** Changes the site makes by itself, such as stock coming back, show up within a minute or two. */
function cached() {
  cacheLife("minutes");
  cacheTag(CATALOGUE_TAG);
}

async function publicProducts(): Promise<CatalogueProduct[]> {
  "use cache";
  cached();
  const today = Date.now();
  return (await marketplace.publicProducts()).map((p) => ({ ...p, isNew: isNew(p, today) }));
}

/** One page of products. `after` is the `next` value of the page before it. */
export async function queryCatalogue(query: ProductQuery, after?: string) {
  const all = filterAndSort(await publicProducts(), { ...query, limit: undefined }).items;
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
  return marketplace.publicShops();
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
  const [shops, products, ratings] = await Promise.all([publicShops(), publicProducts(), marketplace.shopRatings()]);
  return Object.fromEntries(
    shops.map((s) => [s.slug, { count: products.filter((p) => p.shopSlug === s.slug).length, rating: ratings[s.id] }]),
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
  return marketplace.latestReviewsOfShop(shopId, limit);
}

export async function publicReviewsOfProduct(productId: string): Promise<Review[]> {
  "use cache";
  cached();
  return marketplace.publicReviewsOfProduct(productId);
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

/** generateStaticParams for the product and shop pages. A new site has none yet, and Next.js needs at least one. */
export function staticSlugParams<K extends string>(key: K, items: { slug: string }[]): Record<K, string>[] {
  return (items.length ? items : [{ slug: "none-yet" }]).map(({ slug }) => ({ [key]: slug }) as Record<K, string>);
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
  const fromShops: Suggestion[] = (await publicShops())
    .filter((s) => s.name.toLowerCase().includes(needle) || s.craft.toLowerCase().includes(needle))
    .map((s) => ({ label: s.name, href: `/shop/${s.slug}`, kind: "Maker" }));
  const fromProducts: Suggestion[] = filterAndSort(await publicProducts(), { q: needle }).items.map((p) => ({
    label: p.title,
    href: `/p/${p.slug}`,
    kind: "Product",
  }));
  return [...fromCategories, ...fromShops, ...fromProducts].slice(0, limit);
}
