import { database, newId, transaction, type Tx } from "../database/client";
import type { Prisma, ProductStatus, ProductType, Style } from "../database/generated/client";
import { UserError } from "../errors";
import { APPROVED_ITEMS_FOR_AUTOPUBLISH } from "../rules";
import { assertChanged, assertMove, isDuplicate, type Flow } from "./flow";
import { audit, notify, notifyAdmins } from "./messages";
import { assertCategories } from "./categories";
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

/** Which version of the item the form showed: its `updatedAt`. Left out, the item is saved whatever happened since. */
interface Version {
  version?: string;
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
  /** `stockSeen` is the stock the form was opened with. Orders placed since then are taken off the new stock. */
  variants: { sku?: string; label: string; price: number; compareAt?: number; stock: number; stockSeen?: number }[];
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
  { productId, version, intent, input }: { productId?: string; intent: "draft" | "submit"; input: ItemInput } & Version,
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
      assertSameVersion(existing, version);
      await assertUsable(tx, sellerId, input, existing);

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
        ...itemFields(input),
        slug,
        status,
        rejectionReason: null,
        publishedAt: keepsDate ? existing.publishedAt : new Date(),
      };
      if (existing) assertChanged(await tx.product.updateMany({ where: { id, status: existing.status }, data }));
      else await tx.product.create({ data: { ...data, id, shopId: shop.id } });
      await saveParts(tx, id, slug, input);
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

const EDITABLE: ProductStatus[] = ["PENDING_REVIEW", "ACTIVE", "REJECTED", "ARCHIVED"];

/** Whether an admin may correct this item. Drafts are the seller's own, and removed items stay as they were. */
export const canAdminEdit = ({ status }: { status: ProductStatus }): boolean => EDITABLE.includes(status);

/** An admin corrects a seller's item. It keeps its status and its address, and the seller is told why. */
export async function editItemAsAdmin(
  adminId: string,
  { productId, version, reason, input }: { productId: string; reason: string; input: ItemInput } & Version,
): Promise<void> {
  await transaction(async (tx) => {
    const existing = await tx.product.findUnique({
      where: { id: productId },
      include: { ...withParts, shop: true },
    });
    if (!existing) throw new UserError("Item not found.");
    if (!canAdminEdit(existing)) throw new UserError("This item can’t be edited.");
    assertSameVersion(existing, version);
    await assertUsable(tx, adminId, input, existing);
    const { id, slug, status } = existing;
    const before = toProduct(existing);
    assertChanged(await tx.product.updateMany({ where: { id, status }, data: itemFields(input) }));
    await saveParts(tx, id, slug, input);
    const after = toProduct(await tx.product.findUniqueOrThrow({ where: { id }, include: withParts }));
    const changed = CHECKED.filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]));
    if (!changed.length) throw new UserError("You haven’t changed anything yet.");
    const only = (item: Product) => Object.fromEntries(changed.map((key) => [key, item[key]]));
    await notify(tx, existing.shop.ownerId, {
      type: "product.edited",
      title: `CeyLiving changed “${after.title}”`,
      href: `/seller/products/${id}/edit`,
      email: {
        text: [`Reason: ${reason}`, `Changed: ${changed.map((key) => FIELD_NAMES[key]).join(", ")}.`],
        label: "See your item",
      },
    });
    await audit(tx, adminId, "product.edited", "PRODUCT", id, { reason, before: only(before), after: only(after) });
  });
}

const FIELD_NAMES = {
  title: "title",
  categorySlug: "category",
  subcategory: "subcategory",
  description: "description",
  materials: "materials",
  materialNote: "materials in words",
  styles: "style",
  tags: "tags",
  type: "how it’s made",
  processingDays: "processing time",
  dimensions: "dimensions",
  care: "care instructions",
  isHeritage: "traditional craft label",
  isEcoFriendly: "eco-friendly label",
  images: "photos",
  variants: "options, prices or stock",
  customization: "personalization",
} as const;
const CHECKED = Object.keys(FIELD_NAMES) as (keyof typeof FIELD_NAMES)[];

type ExistingItem = Prisma.ProductGetPayload<{ include: typeof withParts }>;

/** The category must still be there, and new photos must belong to the person who saves. */
async function assertUsable(tx: Tx, personId: string, input: ItemInput, existing: ExistingItem | null) {
  if (input.categorySlug) await assertCategories(tx, [input.categorySlug], "categorySlug");
  const photos = input.images.map((i) => i.id);
  const alreadyThere = existing?.images.map((i) => i.photoId);
  await assertPhotosUsable(tx, personId, "PRODUCT_IMAGE", photos, alreadyThere);
}

/** The seller and an admin may have the same item open: the second one to save must see the first change. */
function assertSameVersion(existing: ExistingItem | null, version?: string) {
  if (existing && version && existing.updatedAt.toISOString() !== version)
    throw new UserError("This item was changed after you opened it. Reload the page to see the new version.");
}

/** The item's own columns, without its photos, options and personalization. */
function itemFields(input: ItemInput) {
  return {
    title: input.title,
    categorySlug: input.categorySlug || null,
    subcategory: input.subcategory,
    description: input.description,
    materials: input.materials,
    materialNote: input.materialNote,
    styles: input.styles,
    tags: input.tags,
    type: input.type,
    processingDays: input.type === "MADE_TO_ORDER" ? (input.processingDays ?? null) : null,
    dimensions: input.dimensions,
    care: input.care,
    isHeritage: input.isHeritage,
    isEcoFriendly: input.isEcoFriendly,
    isCustomizable: input.customization.length > 0,
  };
}

/** Writes the photos, options and personalization again, in the order of the form. */
async function saveParts(tx: Tx, productId: string, slug: string, input: ItemInput): Promise<void> {
  // Taking stock locks these rows too: an order is either counted here already, or waits for the new rows.
  const stockNow = await tx.$queryRaw<{ sku: string; stock: number }[]>`
    SELECT sku, stock FROM product_variants WHERE product_id = ${productId} ORDER BY sku FOR UPDATE`;
  const stockOf = ({ sku, stock, stockSeen }: ItemInput["variants"][number]) => {
    const now = stockNow.find((v) => v.sku === sku)?.stock;
    return now === undefined || stockSeen === undefined ? stock : Math.max(0, stock + now - stockSeen);
  };
  await tx.productImage.deleteMany({ where: { productId } });
  await tx.productVariant.deleteMany({ where: { productId } });
  await tx.customizationField.deleteMany({ where: { productId } });
  await tx.productImage.createMany({
    data: input.images.map((image, position) => ({ productId, position, photoId: image.id, alt: image.alt })),
  });
  await tx.productVariant.createMany({
    data: input.variants.map((v, position) => ({
      productId,
      position,
      sku: `${slug.slice(0, 12).toUpperCase()}-${position + 1}`,
      label: v.label,
      priceCents: v.price,
      compareAtPriceCents: v.compareAt,
      stock: stockOf(v),
    })),
  });
  await tx.customizationField.createMany({
    data: input.customization.map((f, position) => ({
      productId,
      position,
      key: `field${position + 1}`,
      label: f.label,
      kind: f.kind,
      options: f.kind === "SELECT" ? f.options : [],
      maxLength: f.maxLength,
      isRequired: f.isRequired,
      helper: f.helper,
    })),
  });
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
