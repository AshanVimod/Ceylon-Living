import "server-only";
import { listPeople } from "@ceyliving/backend/accounts";
import { updateTag } from "next/cache";
import { notFound } from "next/navigation";
import { SHOP_SLUG, TEXT_LIMITS } from "@/lib/config";
import type { PayoutAccount, Product, ProductStatus, Shop } from "@/lib/types";
import { mockData } from "@/mocks/db";
import { UserError } from "./action-helpers";
import { CATALOGUE_TAG } from "./catalogue";
import { notify } from "./notifications";
import { requireRole } from "./session";

// Shops and items of every status, for seller and admin pages. Public pages use catalogue.ts.

type Dated = { id: string; createdAt: string };
const oldestFirst = (a: Dated, b: Dated) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);

export async function listShops(): Promise<Shop[]> {
  return mockData().shops.toSorted(oldestFirst);
}

export async function findShopById(id: string): Promise<Shop | undefined> {
  return mockData().shops.find((s) => s.id === id);
}

/** The person's open shop. Closed shops don't count. */
export async function findShopByOwner(ownerId: string): Promise<Shop | undefined> {
  return mockData().shops.find((s) => s.ownerId === ownerId && s.status !== "CLOSED");
}

export async function listProducts(): Promise<Product[]> {
  return mockData().products.toSorted(oldestFirst);
}

export async function findProductById(id: string): Promise<Product | undefined> {
  return mockData().products.find((p) => p.id === id);
}

export async function productsOfShop(shop: Pick<Shop, "slug">): Promise<Product[]> {
  return (await listProducts()).filter((p) => p.shopSlug === shop.slug);
}

export async function findPayoutAccount(shopId: string): Promise<PayoutAccount | undefined> {
  return mockData().payoutAccounts.find((a) => a.shopId === shopId);
}

/** One row per shop for the admin's list: owner, item count, rating and open reports. */
export async function shopOverview(statuses: ProductStatus[]) {
  const owners = new Map((await listPeople()).map((u) => [u.id, u.name]));
  const { products, reports, reviews } = mockData();
  const ratingOf = (shopId: string) => {
    const stars = reviews.filter((r) => r.shopId === shopId && r.status === "VISIBLE").map((r) => r.rating);
    return stars.length ? { average: stars.reduce((a, b) => a + b, 0) / stars.length, count: stars.length } : undefined;
  };
  return (await listShops()).map((s) => ({
    s,
    rating: ratingOf(s.id),
    ownerName: owners.get(s.ownerId) ?? "Unknown",
    reports: reports.filter((r) => r.targetType === "SHOP" && r.targetId === s.id && r.status === "OPEN").length,
    itemCount: products.filter((p) => p.shopSlug === s.slug && statuses.includes(p.status)).length,
  }));
}

/** The signed-in seller and their own shop, for seller pages. The shop never comes from the address. */
export async function sellerContext(path: string) {
  const user = await requireRole(["SELLER"], path);
  const shop = await findShopByOwner(user.id);
  if (!shop) notFound();
  return { user, shop };
}

/** What is waiting for the seller. */
export async function sellerCounts(shop: Shop) {
  const d = mockData();
  const answered = new Set(d.answers.filter((a) => a.status !== "DELETED").map((a) => a.questionId));
  const inShop = (x: { shopId: string }) => x.shopId === shop.id;
  return {
    newOrders: d.sellerOrders.filter((so) => inShop(so) && so.status === "NEW").length,
    unanswered: d.questions.filter((q) => inShop(q) && q.status === "VISIBLE" && !answered.has(q.id)).length,
    pendingItems: d.products.filter((p) => p.shopSlug === shop.slug && p.status === "PENDING_REVIEW").length,
    unrepliedReviews: d.reviews.filter((r) => inShop(r) && r.status === "VISIBLE" && !r.sellerReply).length,
    openRequests: d.customRequests.filter((r) => inShop(r) && r.status === "OPEN").length,
  };
}

/** How many of the shop's items are on sale. After a few, new items publish without waiting. */
export async function approvedCount(shop: Shop): Promise<number> {
  return (await productsOfShop(shop)).filter((p) => p.status === "ACTIVE").length;
}

/** What a new shop still has to do before it goes live. */
export async function shopChecklist(shop: Shop) {
  const products = await productsOfShop(shop);
  return {
    profileComplete:
      Boolean(shop.logo.id && shop.banner.id && shop.district && shop.dispatchDays && shop.returnPolicy) &&
      shop.story.length >= TEXT_LIMITS.storyMin,
    firstItem: products.some((p) => p.status === "ACTIVE" || p.status === "PENDING_REVIEW"),
    payoutAdded: Boolean(await findPayoutAccount(shop.id)),
  };
}

/** Puts a new shop on the site once its checklist is done. Call it from actions only. */
export async function activateIfReady(shop: Shop): Promise<void> {
  if (shop.status !== "DRAFT") return;
  const c = await shopChecklist(shop);
  if (!(c.profileComplete && c.firstItem && c.payoutAdded)) return;
  shop.status = "ACTIVE";
  updateTag(CATALOGUE_TAG);
  notify(shop.ownerId, "shop.active", "Your shop is now live on CeyLiving", `/shop/${shop.slug}`);
}

/** Throws unless the status flow allows this move. */
export function assertMove<S extends string>(flow: Partial<Record<S, readonly S[]>>, from: S, to: S, what: string) {
  const words = (s: string) => s.toLowerCase().replace(/_/g, " ");
  if (!flow[from]?.includes(to)) throw new UserError(`This ${what} can’t move from ${words(from)} to ${words(to)}.`);
}

/** Text as part of a page address: "Naga Mask" becomes "naga-mask", or "naga-mask-2" if that is taken. */
export function uniqueSlug(text: string, taken: string[]): string {
  const base =
    text
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/&/g, " and ")
      .replace(/[^a-z0-9]+/g, "-")
      .slice(0, SHOP_SLUG.max)
      .replace(/^-+|-+$/g, "") || "item";
  let slug = base;
  for (let n = 2; taken.includes(slug); n++) slug = `${base}-${n}`;
  return slug;
}
