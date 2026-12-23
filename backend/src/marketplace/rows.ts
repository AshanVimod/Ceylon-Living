import type { Prisma } from "../database/generated/client";

// Turns database rows into the shapes the website uses (frontend/src/lib/types.ts): times as text, and nothing
// where the database holds NULL.

export type Plain<T> = T extends null
  ? undefined
  : T extends Date
    ? string
    : T extends (infer U)[]
      ? Plain<U>[]
      : T extends object
        ? { [K in keyof T]: Plain<T[K]> }
        : T;

/** The same type, with every part that may be missing marked as optional. */
type Tidy<T> = T extends (infer U)[]
  ? Tidy<U>[]
  : T extends object
    ? { [K in keyof T as undefined extends T[K] ? never : K]: Tidy<T[K]> } & {
        [K in keyof T as undefined extends T[K] ? K : never]?: Tidy<T[K]>;
      }
    : T;

export function plain<T>(value: T): Plain<T> {
  if (value === null) return undefined as Plain<T>;
  if (value instanceof Date) return value.toISOString() as Plain<T>;
  if (Array.isArray(value)) return value.map(plain) as Plain<T>;
  if (typeof value === "object")
    return Object.fromEntries(Object.entries(value as object).map(([k, v]) => [k, plain(v)])) as Plain<T>;
  return value as Plain<T>;
}

export function toShop(row: Prisma.ShopGetPayload<object>) {
  const { logoPhotoId, logoAlt, bannerPhotoId, bannerAlt, portraitPhotoId, portraitAlt, ...shop } = plain(row);
  return {
    ...shop,
    logo: { id: logoPhotoId, alt: logoAlt },
    banner: { id: bannerPhotoId, alt: bannerAlt },
    portrait: portraitPhotoId ? { id: portraitPhotoId, alt: portraitAlt ?? "" } : undefined,
  };
}
export type Shop = Tidy<ReturnType<typeof toShop>>;

export type Material = "wood" | "fabric" | "clay" | "resin" | "metal" | "natural-fibre" | "recycled" | "other";

const byPosition = { orderBy: { position: "asc" } } as const;
export const withParts = {
  shop: { select: { slug: true, name: true } },
  category: { select: { name: true } },
  images: byPosition,
  variants: byPosition,
  customization: byPosition,
} satisfies Prisma.ProductInclude;

export function toProduct(row: Prisma.ProductGetPayload<{ include: typeof withParts }>) {
  const { shop, category, categorySlug, images, variants, customization, materials, publishedAt, ...item } = plain(row);
  return {
    ...item,
    /** Both are empty in a draft without a category. */
    categorySlug: categorySlug ?? "",
    categoryName: category?.name ?? "",
    shopSlug: shop.slug,
    publishedAt: publishedAt.slice(0, 10),
    materials: materials as Material[],
    images: images.map((i) => ({ id: i.photoId, alt: i.alt })),
    variants: variants.map(({ sku, label, priceCents, compareAtPriceCents, stock }) => ({
      sku,
      label,
      priceCents,
      compareAtPriceCents,
      stock,
    })),
    customization: customization.length
      ? customization.map(({ key, label, kind, options, maxLength, isRequired, helper }) => ({
          key,
          label,
          kind,
          options: kind === "SELECT" ? options : undefined,
          maxLength,
          isRequired,
          helper,
        }))
      : undefined,
  };
}
export type Product = Tidy<ReturnType<typeof toProduct>>;

export function toApplication(row: Prisma.SellerApplicationGetPayload<object>) {
  const { addressLine1, addressLine2, city, district, postalCode, ...application } = plain(row);
  return { ...application, address: { line1: addressLine1, line2: addressLine2, city, district, postalCode } };
}

export interface ShippingAddress {
  recipientName: string;
  line1: string;
  line2?: string;
  city: string;
  district: string;
  postalCode?: string;
  phone: string;
}

export function toOrder(row: Prisma.OrderGetPayload<object>) {
  return { ...plain(row), shippingAddress: row.shippingAddress as unknown as ShippingAddress };
}

export const toSellerOrder = (row: Prisma.SellerOrderGetPayload<object>) => plain(row);

export function toOrderItem(row: Prisma.OrderItemGetPayload<object>) {
  return { ...plain(row), customization: (row.customization ?? undefined) as Record<string, string> | undefined };
}

export function toRequest(row: Prisma.CustomRequestGetPayload<object>) {
  const { quotePriceCents, quoteDays, quoteMessage, quotedAt, ...request } = plain(row);
  return {
    ...request,
    quote:
      quotePriceCents && quoteDays && quotedAt
        ? { priceCents: quotePriceCents, days: quoteDays, message: quoteMessage, quotedAt }
        : undefined,
  };
}
