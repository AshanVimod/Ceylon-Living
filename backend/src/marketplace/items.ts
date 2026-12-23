import { database, newId, transaction, type Tx } from "../database/client";
import type { ProductStatus, ProductType, Style } from "../database/generated/client";
import { UserError } from "../errors";
import { APPROVED_ITEMS_FOR_AUTOPUBLISH } from "../rules";
import { assertChanged, assertMove, isDuplicate, type Flow } from "./flow";
import { audit, notify, notifyAdmins } from "./messages";
import { assertPhotosUsable } from "./photos";
import { toProduct, withParts, type Product, type Shop } from "./rows";
import { activateIfReady, ownShop, uniqueSlug } from "./shops";

// Items of every status. What visitors may see of them is in catalogue.ts.

const SELLER_FLOW: Flow<ProductStatus> = {
  DRAFT: ["DRAFT", "PENDING_REVIEW", "ACTIVE", "ARCHIVED"],
  PENDING_REVIEW: ["DRAFT", "PENDING_REVIEW", "ACTIVE", "ARCHIVED"],
  REJECTED: ["DRAFT", "PENDING_REVIEW", "ACTIVE", "ARCHIVED"],
  ACTIVE: ["ACTIVE", "PENDING_REVIEW", "DRAFT", "ARCHIVED"],
  ARCHIVED: ["DRAFT"],
};
const ADMIN_FLOW: Flow<ProductStatus> = {
  PENDING_REVIEW: ["ACTIVE", "REJECTED", "REMOVED"],
  DRAFT: ["REMOVED"],
  ACTIVE: ["REMOVED"],
  REJECTED: ["REMOVED"],
  ARCHIVED: ["REMOVED"],
};

const oldestFirst = [{ createdAt: "asc" as const }, { id: "asc" as const }];

export async function listProducts(): Promise<Product[]> {
  return (await database().product.findMany({ include: withParts, orderBy: oldestFirst })).map(toProduct);
}

export async function productsOfShop({ id }: Pick<Shop, "id">): Promise<Product[]> {
  const rows = await database().product.findMany({ where: { shopId: id }, include: withParts, orderBy: oldestFirst });
  return rows.map(toProduct);
}

export async function findProductById(id: string): Promise<Product | undefined> {
  const row = await database().product.findUnique({ where: { id }, include: withParts });
  return row ? toProduct(row) : undefined;
}

/** How many of the shop's items are on sale. After a few, new items publish without waiting. */
export async function approvedCount({ id }: Pick<Shop, "id">, db: Tx = database()): Promise<number> {
  return db.product.count({ where: { shopId: id, status: "ACTIVE" } });
}

export interface ItemInput {
  title: string;
  categorySlug: string;
  subcategory: string;
  description: string;
  materials: string[];
  materialNote: string;
  styles: Style[];
  tags: string[];
  type: ProductType;
  processingDays?: number;
  dimensions: string;
  care: string;
  isHeritage: boolean;
  isEcoFriendly: boolean;
  images: { id: string; alt: string }[];
  variants: { label: string; price: number; compareAt?: number; stock: number }[];
  customization: {
    label: string;
    kind: "TEXT" | "SELECT";
    options: string[];
    maxLength: number;
    isRequired: boolean;
    helper?: string;
  }[];
}

/** The seller saves a draft or submits an item. New shops wait for approval; others publish at once. */
export async function saveItem(
  sellerId: string,
  { productId, intent, input }: { productId?: string; intent: "draft" | "submit"; input: ItemInput },
): Promise<ProductStatus> {
  try {
    return await transaction(async (tx) => {
      const shop = await ownShop(tx, sellerId);
      const existing = productId
        ? await tx.product.findUnique({ where: { id: productId, shopId: shop.id }, include: withParts })
        : null;
      if (productId && !existing) throw new UserError("Item not found.");
      if (existing?.status === "REMOVED")
        throw new UserError("This item was removed by CeyLiving and can’t be edited.");
      const { images, variants, customization, ...fields } = input;
      await assertPhotosUsable(
        tx,
        sellerId,
        "PRODUCT_IMAGE",
        images.map((i) => i.id),
        existing?.images.map((i) => i.photoId),
      );

      const others = (await approvedCount(shop, tx)) - (existing?.status === "ACTIVE" ? 1 : 0);
      const status: ProductStatus =
        intent === "draft" ? "DRAFT" : others >= APPROVED_ITEMS_FOR_AUTOPUBLISH ? "ACTIVE" : "PENDING_REVIEW";
      if (existing) assertMove(SELLER_FLOW, existing.status, status, "item");

      const id = existing?.id ?? newId("prod");
      const slug =
        existing && existing.status !== "DRAFT"
          ? existing.slug
          : await uniqueSlug(
              input.title,
              async (s) => (await tx.product.count({ where: { slug: s, id: { not: id } } })) > 0,
            );
      const keepsDate = existing && (existing.status === "ACTIVE" || status !== "ACTIVE");
      const data = {
        ...fields,
        slug,
        status,
        rejectionReason: null,
        processingDays: input.type === "MADE_TO_ORDER" ? (input.processingDays ?? null) : null,
        isCustomizable: customization.length > 0,
        publishedAt: keepsDate ? existing.publishedAt : new Date(),
      };
      if (existing) {
        assertChanged(await tx.product.updateMany({ where: { id, status: existing.status }, data }));
        await tx.productImage.deleteMany({ where: { productId: id } });
        await tx.productVariant.deleteMany({ where: { productId: id } });
        await tx.customizationField.deleteMany({ where: { productId: id } });
      } else await tx.product.create({ data: { ...data, id, shopId: shop.id } });

      await tx.productImage.createMany({
        data: images.map((image, position) => ({ productId: id, position, photoId: image.id, alt: image.alt })),
      });
      await tx.productVariant.createMany({
        data: variants.map((v, position) => ({
          productId: id,
          position,
          sku: `${slug.slice(0, 12).toUpperCase()}-${position + 1}`,
          label: v.label,
          priceCents: v.price,
          compareAtPriceCents: v.compareAt,
          stock: v.stock,
        })),
      });
      await tx.customizationField.createMany({
        data: customization.map((f, position) => ({
          ...f,
          productId: id,
          position,
          key: `field${position + 1}`,
          options: f.kind === "SELECT" ? f.options : [],
        })),
      });
      if (status === "PENDING_REVIEW")
        await notifyAdmins(tx, {
          type: "product.pending",
          title: `New item to review: ${input.title}`,
          href: "/admin/products",
        });
      await activateIfReady(tx, shop.id);
      return status;
    });
  } catch (error) {
    if (isDuplicate(error)) throw new UserError("Another item just took this name. Save again.");
    throw error;
  }
}

/** The seller takes an item off sale, or brings it back as a draft. */
export async function archiveItem(sellerId: string, productId: string, restore: boolean): Promise<void> {
  await transaction(async (tx) => {
    const shop = await ownShop(tx, sellerId);
    const product = await tx.product.findUnique({ where: { id: productId, shopId: shop.id } });
    if (!product) throw new UserError("Item not found.");
    const to = restore ? "DRAFT" : "ARCHIVED";
    assertMove(SELLER_FLOW, product.status, to, "item");
    assertChanged(
      await tx.product.updateMany({ where: { id: productId, status: product.status }, data: { status: to } }),
    );
  });
}

/** An admin approves, rejects or removes an item. Returns its title. */
export async function decideItem(
  adminId: string,
  { productId, decision, reason }: { productId: string; decision: "approve" | "reject" | "remove"; reason?: string },
): Promise<string> {
  return transaction(async (tx) => {
    const product = await tx.product.findUnique({ where: { id: productId }, include: { shop: true } });
    if (!product) throw new UserError("Item not found.");
    const to = ({ approve: "ACTIVE", reject: "REJECTED", remove: "REMOVED" } as const)[decision];
    assertMove(ADMIN_FLOW, product.status, to, "item");
    assertChanged(
      await tx.product.updateMany({
        where: { id: productId, status: product.status },
        data: {
          status: to,
          rejectionReason: reason ?? null,
          ...(to === "ACTIVE" && { publishedAt: new Date() }),
        },
      }),
    );
    const title = {
      ACTIVE: `“${product.title}” is approved and on sale`,
      REJECTED: `“${product.title}” needs changes`,
      REMOVED: `“${product.title}” was removed`,
    }[to];
    await notify(tx, product.shop.ownerId, {
      type: `product.${to.toLowerCase()}`,
      title,
      href: to === "REMOVED" ? "/seller/products" : `/seller/products/${productId}/edit`,
      email: {
        text: [to === "ACTIVE" ? "Customers can now find and order it." : `Reason: ${reason}`],
        label: "Open your items",
      },
    });
    await activateIfReady(tx, product.shopId);
    await audit(tx, adminId, `product.${decision}`, "PRODUCT", productId, {
      reason,
      before: product.status,
      after: to,
    });
    return product.title;
  });
}
