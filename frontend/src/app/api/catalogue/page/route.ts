import type { NextRequest } from "next/server";
import { parseProductQuery } from "@/lib/catalogue";
import { PAGE_SIZE } from "@/lib/config";
import { getPublicShop, publicProductsOfShop, queryCatalogue } from "@/services/catalogue";
import { refuseTooManyReads } from "@/services/limits";
import { getCategories } from "@/services/categories";

/** The next page of a listing, for "Load more". Only public items are returned. */
export async function GET(request: NextRequest) {
  const refused = refuseTooManyReads(request.headers);
  if (refused) return refused;
  const params = Object.fromEntries(request.nextUrl.searchParams);
  if (params.shop !== undefined) {
    const shop = await getPublicShop(params.shop);
    if (!shop) return Response.json({ items: [], next: null });
    const { items, next } = await publicProductsOfShop(shop.slug, PAGE_SIZE, params.after);
    return Response.json({ items, next: next ?? null });
  }
  const { items, next } = await queryCatalogue(
    { ...parseProductQuery(params, await getCategories()), limit: PAGE_SIZE },
    params.after,
  );
  return Response.json({ items, next: next ?? null });
}
