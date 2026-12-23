import type { LookupProduct } from "./catalogue";
import { shippingForSubtotal, type Fees } from "./config";
import type { CartLine } from "@/services/cart";
import type { ProductVariant } from "./types";

export interface PricedLine extends CartLine {
  product: LookupProduct;
  variant: ProductVariant;
  lineTotalCents: number;
}

export interface ShopGroup {
  shop: LookupProduct["shop"];
  lines: PricedLine[];
  subtotalCents: number;
  shippingCents: number;
}

/**
 * Prices the cart from current catalogue prices, never from stored values,
 * and splits it per shop with a flat delivery fee each. Items no longer for sale are dropped.
 * The fees arrive together with the products.
 */
export function summarizeCart(cart: CartLine[], products: Map<string, LookupProduct>, fees?: Fees) {
  const groups = new Map<string, ShopGroup>();
  for (const line of cart) {
    const product = products.get(line.productSlug);
    const variant = product?.variants.find((v) => v.sku === line.sku);
    if (!product || !variant) continue;
    const priced: PricedLine = { ...line, product, variant, lineTotalCents: variant.priceCents * line.quantity };
    const group = groups.get(product.shop.slug) ?? {
      shop: product.shop,
      lines: [],
      subtotalCents: 0,
      shippingCents: 0,
    };
    group.lines.push(priced);
    group.subtotalCents += priced.lineTotalCents;
    groups.set(product.shop.slug, group);
  }
  const list = [...groups.values()].map((g) => ({
    ...g,
    shippingCents: fees ? shippingForSubtotal(g.subtotalCents, fees) : 0,
  }));
  const subtotalCents = list.reduce((s, g) => s + g.subtotalCents, 0);
  const shippingCents = list.reduce((s, g) => s + g.shippingCents, 0);
  const unavailable = cart.filter((l) => !products.get(l.productSlug)?.variants.some((v) => v.sku === l.sku));
  return { groups: list, subtotalCents, shippingCents, totalCents: subtotalCents + shippingCents, unavailable };
}
