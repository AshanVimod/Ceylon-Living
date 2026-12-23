import { changeRole } from "../accounts/people";
import { database, transaction, type Tx } from "../database/client";
import type { ShopStatus } from "../database/generated/client";
import { UserError } from "../errors";
import { SHOP_STORY_MIN } from "../rules";
import { encrypt } from "../security/encryption";
import { assertChanged, assertMove, isDuplicate, type Flow } from "./flow";
import { audit, notify } from "./messages";
import { OPEN_STATUSES } from "./orders";
import { assertPhotosUsable } from "./photos";
import { plain, toShop, type Shop } from "./rows";

// Shops of every status. What visitors may see of them is in catalogue.ts.

const FLOW: Flow<ShopStatus> = {
  DRAFT: ["ACTIVE", "CLOSED"],
  ACTIVE: ["SUSPENDED", "CLOSED"],
  SUSPENDED: ["ACTIVE", "CLOSED"],
};

const oldestFirst = [{ createdAt: "asc" as const }, { id: "asc" as const }];

export async function listShops(): Promise<Shop[]> {
  return (await database().shop.findMany({ orderBy: oldestFirst })).map(toShop);
}

export async function findShopById(id: string): Promise<Shop | undefined> {
  const row = await database().shop.findUnique({ where: { id } });
  return row ? toShop(row) : undefined;
}

/** The person's open shop. Closed shops don't count. */
export async function findShopByOwner(ownerId: string, db: Tx = database()): Promise<Shop | undefined> {
  const row = await db.shop.findFirst({ where: { ownerId, status: { not: "CLOSED" } } });
  return row ? toShop(row) : undefined;
}

/** The seller's own shop, for everything a seller changes. The shop never comes from the browser. */
export async function ownShop(tx: Tx, sellerId: string): Promise<Shop> {
  const shop = await findShopByOwner(sellerId, tx);
  if (!shop) throw new UserError("You don’t have a shop yet.");
  return shop;
}

/** One row per shop for the admin's list: item count, rating and open reports. */
export async function shopOverview() {
  const db = database();
  const [shops, ratings, reports] = await Promise.all([
    db.shop.findMany({
      orderBy: oldestFirst,
      include: {
        owner: { select: { name: true } },
        _count: { select: { products: { where: { status: { not: "REMOVED" } } } } },
      },
    }),
    db.review.groupBy({ by: ["shopId"], where: { status: "VISIBLE" }, _avg: { rating: true }, _count: true }),
    db.report.groupBy({ by: ["targetId"], where: { targetType: "SHOP", status: "OPEN" }, _count: true }),
  ]);
  return shops.map(({ owner, _count, ...shop }) => {
    const rating = ratings.find((r) => r.shopId === shop.id);
    return {
      s: toShop(shop),
      ownerName: owner.name,
      itemCount: _count.products,
      rating: rating ? { average: rating._avg.rating!, count: rating._count } : undefined,
      reports: reports.find((r) => r.targetId === shop.id)?._count ?? 0,
    };
  });
}

/** What is waiting for the seller. */
export async function sellerCounts({ id: shopId }: Pick<Shop, "id">) {
  const db = database();
  const [newOrders, unanswered, pendingItems, unrepliedReviews, openRequests] = await Promise.all([
    db.sellerOrder.count({ where: { shopId, status: "NEW" } }),
    db.productQuestion.count({
      where: { shopId, status: "VISIBLE", answers: { none: { status: { not: "DELETED" } } } },
    }),
    db.product.count({ where: { shopId, status: "PENDING_REVIEW" } }),
    db.review.count({ where: { shopId, status: "VISIBLE", sellerReply: null } }),
    db.customRequest.count({ where: { shopId, status: "OPEN" } }),
  ]);
  return { newOrders, unanswered, pendingItems, unrepliedReviews, openRequests };
}

/** What a new shop still has to do before it goes live. */
export async function shopChecklist(shop: Shop, db: Tx = database()) {
  const items = await db.product.count({
    where: { shopId: shop.id, status: { in: ["ACTIVE", "PENDING_REVIEW"] } },
  });
  const account = await db.payoutAccount.count({ where: { shopId: shop.id } });
  return {
    profileComplete:
      Boolean(shop.logo.id && shop.banner.id && shop.district && shop.dispatchDays && shop.returnPolicy) &&
      shop.story.length >= SHOP_STORY_MIN,
    firstItem: items > 0,
    payoutAdded: account > 0,
  };
}

/** Puts a new shop on the site once its checklist is done. Returns its status. */
export async function activateIfReady(tx: Tx, shopId: string): Promise<ShopStatus> {
  const shop = toShop(await tx.shop.findUniqueOrThrow({ where: { id: shopId } }));
  if (shop.status !== "DRAFT") return shop.status;
  if (!Object.values(await shopChecklist(shop, tx)).every(Boolean)) return shop.status;
  assertChanged(await tx.shop.updateMany({ where: { id: shopId, status: "DRAFT" }, data: { status: "ACTIVE" } }));
  await notify(tx, shop.ownerId, {
    type: "shop.active",
    title: "Your shop is now live on CeyLiving",
    href: `/shop/${shop.slug}`,
    email: { text: [`Customers can now find ${shop.name} and order from it.`], label: "See your shop" },
  });
  return "ACTIVE";
}

export interface ShopInput {
  name: string;
  slug: string;
  craft: string;
  district: string;
  story: string;
  quote?: string;
  dispatchDays: string;
  returnPolicy: string;
  logo: { id: string; alt: string };
  banner: { id: string; alt: string };
}

/** The seller changes their shop. Returns its status, because a finished profile can open the shop. */
export async function updateShop(sellerId: string, input: ShopInput): Promise<ShopStatus> {
  try {
    return await transaction(async (tx) => {
      const shop = await ownShop(tx, sellerId);
      const { logo, banner, quote = "", ...fields } = input;
      await assertPhotosUsable(tx, sellerId, "SHOP_LOGO", [logo.id], [shop.logo.id]);
      await assertPhotosUsable(tx, sellerId, "SHOP_BANNER", [banner.id], [shop.banner.id]);
      await tx.shop.update({
        where: { id: shop.id },
        data: {
          ...fields,
          quote,
          logoPhotoId: logo.id,
          logoAlt: logo.alt,
          bannerPhotoId: banner.id,
          bannerAlt: banner.alt,
        },
      });
      return activateIfReady(tx, shop.id);
    });
  } catch (error) {
    if (!isDuplicate(error)) throw error;
    throw new UserError("That web address is taken.", { slug: "That web address is taken. Choose another." });
  }
}

/** Where an encrypted account number belongs. */
export const bankDetailsOf = (shopId: string) => `payout_accounts:${shopId}`;

export async function findPayoutAccount(shopId: string) {
  const row = await database().payoutAccount.findUnique({ where: { shopId }, omit: { accountNumber: true } });
  return row ? plain(row) : undefined;
}

/** The number is encrypted. Everyone, the seller too, only sees its last four digits; for admins see payouts.ts. */
export async function savePayoutAccount(
  sellerId: string,
  { accountNumber, ...input }: { accountName: string; bankName: string; branch: string; accountNumber: string },
): Promise<void> {
  await transaction(async (tx) => {
    const shop = await ownShop(tx, sellerId);
    const data = {
      ...input,
      accountLast4: accountNumber.slice(-4),
      accountNumber: encrypt(accountNumber, bankDetailsOf(shop.id)),
      verifiedAt: null,
    };
    const isChange = (await tx.payoutAccount.count({ where: { shopId: shop.id } })) > 0;
    await tx.payoutAccount.upsert({
      where: { shopId: shop.id },
      create: { shopId: shop.id, ...data },
      update: data,
    });
    if (isChange)
      await notify(tx, sellerId, {
        type: "payout.account_changed",
        title: "Your payout bank account was changed",
        href: "/seller/payouts",
        email: {
          text: [
            `Payouts for ${shop.name} now go to the account ending in ${data.accountLast4}.`,
            "If this wasn’t you, change your password straight away and contact us.",
          ],
          label: "Check your payout details",
        },
      });
    await activateIfReady(tx, shop.id);
  });
}

export interface ShopDecision {
  shopId: string;
  decision: "suspend" | "reinstate" | "close" | "verify" | "unverify";
  reason?: string;
}

/** An admin suspends, reinstates, verifies or closes a shop. Returns its name. */
export async function decideShop(adminId: string, { shopId, decision, reason }: ShopDecision): Promise<string> {
  return transaction(async (tx) => {
    const shop = await tx.shop.findUnique({ where: { id: shopId } });
    if (!shop) throw new UserError("Shop not found.");
    const before = { status: shop.status, isVerified: shop.isVerified };
    const after = { ...before };
    const say = (type: string, title: string, href: string, text: string) =>
      notify(tx, shop.ownerId, {
        type,
        title,
        href,
        email: { text: [text, ...(reason ? [`Reason: ${reason}`] : [])], label: "Open your account" },
      });

    if (decision === "suspend") {
      assertMove(FLOW, shop.status, (after.status = "SUSPENDED"), "shop");
      await say(
        "shop.suspended",
        "Your shop has been suspended",
        "/seller",
        "Customers can’t see your shop or its items.",
      );
    } else if (decision === "reinstate") {
      if (shop.status !== "SUSPENDED") throw new UserError("Only a suspended shop can be reinstated.");
      after.status = "ACTIVE";
      await say(
        "shop.reinstated",
        "Your shop is live again",
        "/seller",
        "Customers can see and order your items again.",
      );
    } else if (decision === "close") {
      assertMove(FLOW, shop.status, (after.status = "CLOSED"), "shop");
      const open = await tx.sellerOrder.count({ where: { shopId, status: { in: OPEN_STATUSES } } });
      if (open) throw new UserError(`Finish or refund ${open} open order(s) before closing this shop.`);
      await tx.product.updateMany({ where: { shopId, status: { not: "REMOVED" } }, data: { status: "ARCHIVED" } });
      await changeRole(shop.ownerId, "SELLER", "CUSTOMER", tx);
      await say("shop.closed", "Your shop has been closed", "/account", "You can still shop as a customer.");
    } else after.isVerified = decision === "verify";

    const statusReason = after.status === "ACTIVE" ? null : (reason ?? shop.statusReason);
    assertChanged(
      await tx.shop.updateMany({ where: { id: shopId, status: before.status }, data: { ...after, statusReason } }),
    );
    await audit(tx, adminId, `shop.${decision}`, "SHOP", shopId, { reason, before, after });
    return shop.name;
  });
}

/** Text as part of a page address: "Naga Mask" becomes "naga-mask", or "naga-mask-2" if that is taken. */
export async function uniqueSlug(text: string, isTaken: (slug: string) => Promise<boolean>): Promise<string> {
  const base =
    text
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/&/g, " and ")
      .replace(/[^a-z0-9]+/g, "-")
      .slice(0, 60)
      .replace(/^-+|-+$/g, "") || "item";
  let slug = base;
  for (let n = 2; await isTaken(slug); n++) slug = `${base}-${n}`;
  return slug;
}
