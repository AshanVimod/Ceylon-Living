import { database } from "../database/client";
import { plain, toProduct, toShop, withParts } from "./rows";

// What every visitor may see: active items of active shops, rated by visible reviews only.

const onSale = { status: "ACTIVE", shop: { status: "ACTIVE" } } as const;

interface Rating {
  average: number;
  count: number;
}

async function ratings(by: "productId" | "shopId"): Promise<Map<string, Rating>> {
  const rows = await database().review.groupBy({
    by: [by],
    where: { status: "VISIBLE" },
    _avg: { rating: true },
    _count: true,
  });
  return new Map(rows.map((row) => [row[by]!, { average: row._avg.rating!, count: row._count }]));
}

/** Everything on sale, with the shop's name and the rating. */
export async function publicProducts() {
  const [rows, rated] = await Promise.all([
    database().product.findMany({ where: onSale, include: withParts, orderBy: { id: "asc" } }),
    ratings("productId"),
  ]);
  return rows.map((row) => ({ ...toProduct(row), shopName: row.shop.name, rating: rated.get(row.id) }));
}

export async function publicShops() {
  return (await database().shop.findMany({ where: { status: "ACTIVE" }, orderBy: { id: "asc" } })).map(toShop);
}

/** Ratings by shop id. */
export async function shopRatings(): Promise<Record<string, Rating>> {
  return Object.fromEntries(await ratings("shopId"));
}

const newestFirst = [{ createdAt: "desc" as const }, { id: "desc" as const }];

export async function publicReviewsOfProduct(productId: string) {
  const where = { productId, status: "VISIBLE" as const, product: onSale };
  return plain(await database().review.findMany({ where, orderBy: newestFirst }));
}

/** A shop's newest reviews, with the titles of the items they are about. */
export async function latestReviewsOfShop(shopId: string, limit: number) {
  const rows = await database().review.findMany({
    where: { shopId, status: "VISIBLE", product: onSale },
    orderBy: newestFirst,
    take: limit,
    include: { product: { select: { title: true } } },
  });
  return rows.map(({ product, ...review }) => ({ review: plain(review), productTitle: product.title }));
}
