"use server";

import { changeRole } from "@ceyliving/backend/accounts";
import { refresh, updateTag } from "next/cache";
import type { ActionResult, ActionState } from "@/lib/action-result";
import { APPROVED_ITEMS_FOR_AUTOPUBLISH } from "@/lib/config";
import type { Product, ProductStatus, Shop, ShopStatus } from "@/lib/types";
import { id } from "@/lib/validation/common";
import { productDecisionSchema, productSchema, type ProductInput } from "@/lib/validation/product";
import { payoutSchema, shopDecisionSchema, shopSchema } from "@/lib/validation/shop";
import { mockData } from "@/mocks/db";
import { formToObject, newId, parseInput, requireActor, requireAdmin, runAction, UserError } from "./action-helpers";
import { audit } from "./audit";
import { CATALOGUE_TAG } from "./catalogue";
import { notify, notifyAdmins } from "./notifications";
import { assertPhotosUsable } from "./photos";
import { activateIfReady, approvedCount, assertMove, findShopByOwner, uniqueSlug } from "./shops";

// Sellers change their own shop and items; admins approve, suspend and remove.

const SHOP_FLOW: Partial<Record<ShopStatus, readonly ShopStatus[]>> = {
  DRAFT: ["ACTIVE", "CLOSED"],
  ACTIVE: ["SUSPENDED", "CLOSED"],
  SUSPENDED: ["ACTIVE", "CLOSED"],
};
const SELLER_ITEM_FLOW: Partial<Record<ProductStatus, readonly ProductStatus[]>> = {
  DRAFT: ["DRAFT", "PENDING_REVIEW", "ACTIVE", "ARCHIVED"],
  PENDING_REVIEW: ["DRAFT", "PENDING_REVIEW", "ACTIVE", "ARCHIVED"],
  REJECTED: ["DRAFT", "PENDING_REVIEW", "ACTIVE", "ARCHIVED"],
  ACTIVE: ["ACTIVE", "PENDING_REVIEW", "DRAFT", "ARCHIVED"],
  ARCHIVED: ["DRAFT"],
};
const ADMIN_ITEM_FLOW: Partial<Record<ProductStatus, readonly ProductStatus[]>> = {
  PENDING_REVIEW: ["ACTIVE", "REJECTED", "REMOVED"],
  DRAFT: ["REMOVED"],
  ACTIVE: ["REMOVED"],
  REJECTED: ["REMOVED"],
  ARCHIVED: ["REMOVED"],
};
const OPEN_ORDER = ["PENDING_PAYMENT", "NEW", "ACCEPTED", "IN_PROGRESS", "DISPATCHED"];

async function requireOwnShop(): Promise<{ sellerId: string; shop: Shop }> {
  const actor = await requireActor();
  const shop = actor.role === "SELLER" ? await findShopByOwner(actor.id) : undefined;
  if (!shop) throw new UserError("You don’t have a shop yet.");
  return { sellerId: actor.id, shop };
}

export async function updateShopAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const { sellerId, shop } = await requireOwnShop();
    const raw = formToObject(form);
    const input = parseInput(shopSchema, {
      ...raw,
      logo: { id: raw["logo.id"], alt: raw["logo.alt"] },
      banner: { id: raw["banner.id"], alt: raw["banner.alt"] },
    });
    const { shops, products } = mockData();
    if (shops.some((s) => s.slug === input.slug && s.id !== shop.id))
      throw new UserError("That web address is taken.", { slug: "That web address is taken. Choose another." });
    assertPhotosUsable(sellerId, "SHOP_LOGO", [input.logo.id], [shop.logo.id]);
    assertPhotosUsable(sellerId, "SHOP_BANNER", [input.banner.id], [shop.banner.id]);
    for (const p of products) if (p.shopSlug === shop.slug) p.shopSlug = input.slug;
    Object.assign(shop, { ...input, quote: input.quote ?? "", updatedAt: new Date().toISOString() });
    await activateIfReady(shop);
    updateTag(CATALOGUE_TAG);
    return { ok: true, message: shop.status === "ACTIVE" ? "Shop saved. It’s live on CeyLiving." : "Shop saved." };
  });
}

/** Keeps only the last four digits of the account number. The backend will store the rest encrypted. */
export async function savePayoutAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const { shop } = await requireOwnShop();
    const { accountNumber, ...input } = parseInput(payoutSchema, formToObject(form));
    const d = mockData();
    const now = new Date().toISOString();
    d.payoutAccounts = d.payoutAccounts.filter((a) => a.shopId !== shop.id);
    d.payoutAccounts.push({
      ...input,
      shopId: shop.id,
      accountLast4: accountNumber.slice(-4),
      createdAt: now,
      updatedAt: now,
    });
    await activateIfReady(shop);
    refresh();
    return { ok: true, message: "Payout details saved." };
  });
}

function itemFields(input: ProductInput, shop: Shop, slug: string) {
  const { customization, variants, type, ...rest } = input;
  return {
    ...rest,
    slug,
    type,
    shopSlug: shop.slug,
    processingDays: type === "MADE_TO_ORDER" ? input.processingDays : undefined,
    isCustomizable: customization.length > 0,
    variants: variants.map((v, i) => ({
      sku: `${slug.slice(0, 12).toUpperCase()}-${i + 1}`,
      label: v.label,
      priceCents: v.price,
      compareAtPriceCents: v.compareAt,
      stock: v.stock,
    })),
    customization: customization.map((f, i) => ({
      ...f,
      key: `field${i + 1}`,
      options: f.kind === "SELECT" ? f.options : undefined,
    })),
  };
}

/** Saves a draft or submits the item. New shops wait for approval; others publish at once. */
export async function saveProductAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const { sellerId, shop } = await requireOwnShop();
    const intent = form.get("intent") === "submit" ? "submit" : "draft";
    let payload: unknown;
    try {
      payload = JSON.parse(String(form.get("payload") ?? ""));
    } catch {
      throw new UserError("The form couldn’t be read. Reload the page and try again.");
    }
    const input = parseInput(productSchema(intent), payload);
    const { products } = mockData();
    const productId = form.get("productId");
    const existing = productId ? products.find((p) => p.id === productId && p.shopSlug === shop.slug) : undefined;
    if (productId && !existing) throw new UserError("Item not found.");
    if (existing?.status === "REMOVED") throw new UserError("This item was removed by CeyLiving and can’t be edited.");
    assertPhotosUsable(
      sellerId,
      "PRODUCT_IMAGE",
      input.images.map((i) => i.id),
      existing?.images.map((i) => i.id),
    );

    const others = (await approvedCount(shop)) - (existing?.status === "ACTIVE" ? 1 : 0);
    const status: ProductStatus =
      intent === "draft" ? "DRAFT" : others >= APPROVED_ITEMS_FOR_AUTOPUBLISH ? "ACTIVE" : "PENDING_REVIEW";
    if (existing) assertMove(SELLER_ITEM_FLOW, existing.status, status, "item");
    const taken = products.filter((p) => p !== existing).map((p) => p.slug);
    const slug = existing && existing.status !== "DRAFT" ? existing.slug : uniqueSlug(input.title, taken);
    const now = new Date().toISOString();
    const publishedAt =
      existing && (existing.status === "ACTIVE" || status !== "ACTIVE") ? existing.publishedAt : now.slice(0, 10);
    const changes = {
      ...itemFields(input, shop, slug),
      status,
      rejectionReason: undefined,
      updatedAt: now,
      publishedAt,
    };
    const product: Product = existing ?? { ...changes, id: newId("prod"), createdAt: now };
    if (existing) Object.assign(existing, changes);
    else products.push(product);

    if (status === "PENDING_REVIEW")
      await notifyAdmins("product.pending", `New item to review: ${product.title}`, "/admin/products");
    await activateIfReady(shop);
    updateTag(CATALOGUE_TAG);
    const messages = {
      DRAFT: "Draft saved.",
      PENDING_REVIEW: "Submitted. We’ll review it shortly; you’ll get a notification.",
      ACTIVE: "Published. It’s on sale now.",
    };
    return { ok: true, message: messages[status as keyof typeof messages] };
  });
}

export async function archiveProductAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const { shop } = await requireOwnShop();
    const productId = parseInput(id, form.get("productId"));
    const product = mockData().products.find((p) => p.id === productId && p.shopSlug === shop.slug);
    if (!product) throw new UserError("Item not found.");
    const restore = form.get("restore") === "1";
    const to = restore ? "DRAFT" : "ARCHIVED";
    assertMove(SELLER_ITEM_FLOW, product.status, to, "item");
    Object.assign(product, { status: to, updatedAt: new Date().toISOString() });
    updateTag(CATALOGUE_TAG);
    return { ok: true, message: restore ? "Moved back to drafts." : "Archived." };
  });
}

/** An admin approves, rejects or removes an item. */
export async function decideProductAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireAdmin();
    const input = parseInput(productDecisionSchema, formToObject(form));
    const { products, shops } = mockData();
    const product = products.find((p) => p.id === input.productId);
    if (!product) throw new UserError("Item not found.");
    const to = input.decision === "approve" ? "ACTIVE" : input.decision === "reject" ? "REJECTED" : "REMOVED";
    assertMove(ADMIN_ITEM_FLOW, product.status, to, "item");
    const before = product.status;
    const reason = input.decision === "approve" ? undefined : input.reason;
    const now = new Date().toISOString();
    Object.assign(product, { status: to, rejectionReason: reason, updatedAt: now });
    if (to === "ACTIVE") product.publishedAt = now.slice(0, 10);
    const title = {
      ACTIVE: `“${product.title}” is approved and on sale`,
      REJECTED: `“${product.title}” needs changes`,
      REMOVED: `“${product.title}” was removed`,
    }[to];
    const shop = shops.find((s) => s.slug === product.shopSlug);
    if (shop) {
      const href = to === "REMOVED" ? "/seller/products" : `/seller/products/${product.id}/edit`;
      notify(shop.ownerId, `product.${to.toLowerCase()}`, title, href);
      await activateIfReady(shop);
    }
    audit(admin.id, `product.${input.decision}`, "PRODUCT", product.id, { reason, before, after: to });
    updateTag(CATALOGUE_TAG);
    return { ok: true, message: `“${product.title}” updated.` };
  });
}

/** An admin suspends, reinstates, verifies or closes a shop. */
export async function decideShopAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireAdmin();
    const input = parseInput(shopDecisionSchema, formToObject(form));
    const d = mockData();
    const shop = d.shops.find((s) => s.id === input.shopId);
    if (!shop) throw new UserError("Shop not found.");
    const before = { status: shop.status, isVerified: shop.isVerified };
    const reason = "reason" in input ? input.reason : undefined;
    if (input.decision === "suspend") {
      assertMove(SHOP_FLOW, shop.status, "SUSPENDED", "shop");
      Object.assign(shop, { status: "SUSPENDED", statusReason: reason });
      notify(shop.ownerId, "shop.suspended", "Your shop has been suspended", "/seller");
    } else if (input.decision === "reinstate") {
      if (shop.status !== "SUSPENDED") throw new UserError("Only a suspended shop can be reinstated.");
      Object.assign(shop, { status: "ACTIVE", statusReason: undefined });
      notify(shop.ownerId, "shop.reinstated", "Your shop is live again", "/seller");
    } else if (input.decision === "close") {
      assertMove(SHOP_FLOW, shop.status, "CLOSED", "shop");
      const open = d.sellerOrders.filter((so) => so.shopId === shop.id && OPEN_ORDER.includes(so.status)).length;
      if (open) throw new UserError(`Finish or refund ${open} open order(s) before closing this shop.`);
      for (const p of d.products) if (p.shopSlug === shop.slug && p.status !== "REMOVED") p.status = "ARCHIVED";
      await changeRole(shop.ownerId, "SELLER", "CUSTOMER");
      Object.assign(shop, { status: "CLOSED", statusReason: reason });
      notify(shop.ownerId, "shop.closed", "Your shop has been closed", "/account");
    } else {
      shop.isVerified = input.decision === "verify";
    }
    shop.updatedAt = new Date().toISOString();
    audit(admin.id, `shop.${input.decision}`, "SHOP", shop.id, {
      reason,
      before,
      after: { status: shop.status, isVerified: shop.isVerified },
    });
    updateTag(CATALOGUE_TAG);
    return { ok: true, message: `${shop.name} updated.` };
  });
}
