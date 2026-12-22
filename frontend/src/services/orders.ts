import "server-only";
import { summarizeCart } from "@/lib/cart-summary";
import { BUYER_DATA_VISIBLE_DAYS, PAYMENT_WINDOW_HOURS } from "@/lib/config";
import { daysSince } from "@/lib/format";
import type { CustomizationField, Order, OrderItem, SellerOrder } from "@/lib/types";
import type { CheckoutInput } from "@/lib/validation/checkout";
import { orderMessage, whatsappLink } from "@/lib/whatsapp";
import { mockData } from "@/mocks/db";
import { UserError } from "./action-helpers";
import { lookupProducts, publicShops, queryCatalogue } from "./catalogue";
import { getWhatsAppNumber } from "./settings";

export interface PlacedOrder {
  order: Order;
  shops: { name: string; shippingCents: number; items: OrderItem[] }[];
  /** Undefined while no WhatsApp number is set. */
  whatsappUrl?: string;
}

/** An order by its private id (never by its number, which is easy to guess). */
export async function findPlacedOrder(orderId: string): Promise<PlacedOrder | undefined> {
  const data = mockData();
  const order = data.orders.find((o) => o.id === orderId);
  if (!order) return undefined;
  const shops = data.sellerOrders
    .filter((so) => so.orderId === order.id)
    .map((so) => ({
      name: data.shops.find((s) => s.id === so.shopId)?.name ?? "",
      shippingCents: so.shippingCents,
      items: data.orderItems.filter((i) => i.sellerOrderId === so.id),
    }));
  const number = await getWhatsAppNumber();
  const items = shops
    .flatMap((s) => s.items)
    .map((i) => ({ title: i.productTitle, option: chosenOption(i), quantity: i.quantity }));
  return { order, shops, whatsappUrl: number ? whatsappLink(number, orderMessage({ ...order, items })) : undefined };
}

/** The size or colour the customer chose, or undefined for an item sold in one form only. */
export function chosenOption(item: OrderItem): string | undefined {
  const product = mockData().products.find((p) => p.id === item.productId);
  return product && product.variants.length > 1 ? item.variantLabel : undefined;
}

/** The personal details of one item, by label, checked against what the item asks for. */
function checkCustomization(title: string, fields: CustomizationField[], values: Record<string, string>) {
  const checked: Record<string, string> = {};
  for (const field of fields) {
    const value = (values[field.key] ?? "").trim();
    const label = field.label.replace(" (optional)", "");
    const wrongOption = field.kind === "SELECT" && value && !field.options?.includes(value);
    if ((field.isRequired && !value) || value.length > field.maxLength || wrongOption)
      throw new UserError(`Check “${label}” for ${title}: open the item and add it again.`);
    if (value) checked[label] = value;
  }
  return checked;
}

function nextOrderNumber(): string {
  const last = Math.max(0, ...mockData().orders.map((o) => Number(o.orderNumber.split("-").at(-1))));
  return `CM-${new Date().getFullYear()}-${String(last + 1).padStart(6, "0")}`;
}

/**
 * Creates an order that waits for payment. Prices, delivery and stock come from the catalogue, never from the browser.
 * The same idempotency key always gives the same order, so a double click can't order twice.
 * The demo doesn't take the items out of stock or cancel unpaid orders; the backend will.
 */
export async function placeOrder(input: CheckoutInput, customerId?: string): Promise<PlacedOrder> {
  if (!(await getWhatsAppNumber())) throw new UserError("We can’t take orders right now. Please try again later.");
  const orderId = `order_${input.idempotencyKey}`;

  const slugs = [...new Set(input.lines.map((l) => l.productSlug))];
  const [{ items: products }, summaries, shops] = await Promise.all([
    queryCatalogue({ slugs }),
    lookupProducts(slugs),
    publicShops(),
  ]);
  const wanted = new Map<string, number>();
  const lines = input.lines.map((line, i) => {
    const product = products.find((p) => p.slug === line.productSlug);
    const variant = product?.variants.find((v) => v.sku === line.sku);
    if (!product || !variant)
      throw new UserError("Something in your order is no longer for sale. Remove it and try again.");
    const quantity = (wanted.get(variant.sku) ?? 0) + line.quantity;
    wanted.set(variant.sku, quantity);
    if (product.type === "READY_TO_SHIP" && quantity > variant.stock)
      throw new UserError(
        variant.stock
          ? `Only ${variant.stock} left of ${product.title}.`
          : `${product.title} is sold out in this option.`,
      );
    const customization = checkCustomization(product.title, product.customization ?? [], line.customization);
    return { ...line, key: String(i), customization };
  });

  const { groups, subtotalCents, shippingCents, totalCents } = summarizeCart(
    lines,
    new Map(summaries.map((p) => [p.slug, p])),
  );
  // Checked last, with nothing awaited between here and saving, so two clicks at once still make one order.
  const data = mockData();
  if (!data.orders.some((o) => o.id === orderId)) {
    const now = new Date();
    data.orders.push({
      id: orderId,
      orderNumber: nextOrderNumber(),
      customerId,
      shippingAddress: input.shippingAddress,
      subtotalCents,
      shippingCents,
      totalCents,
      placedAt: now.toISOString(),
      paymentStatus: "PENDING",
      expiresAt: new Date(now.getTime() + PAYMENT_WINDOW_HOURS * 3_600_000).toISOString(),
    });
    groups.forEach((group, i) => {
      const sellerOrder: SellerOrder = {
        id: `so_${orderId}_${i}`,
        orderId,
        shopId: shops.find((s) => s.slug === group.shop.slug)!.id,
        status: "PENDING_PAYMENT",
        subtotalCents: group.subtotalCents,
        shippingCents: group.shippingCents,
        updatedAt: now.toISOString(),
      };
      data.sellerOrders.push(sellerOrder);
      for (const line of group.lines)
        data.orderItems.push({
          id: `item_${orderId}_${line.key}`,
          sellerOrderId: sellerOrder.id,
          productId: products.find((p) => p.slug === line.productSlug)!.id,
          variantSku: line.sku,
          productTitle: line.product.title,
          variantLabel: line.variant.label,
          unitPriceCents: line.variant.priceCents,
          quantity: line.quantity,
          customization: line.customization,
        });
    });
  }
  return (await findPlacedOrder(orderId))!;
}

export interface OrderWithParts {
  order: Order;
  sellerOrders: { sellerOrder: SellerOrder; items: OrderItem[] }[];
}

function withParts(order: Order): OrderWithParts {
  const { sellerOrders, orderItems } = mockData();
  return {
    order,
    sellerOrders: sellerOrders
      .filter((so) => so.orderId === order.id)
      .map((so) => ({ sellerOrder: so, items: orderItems.filter((i) => i.sellerOrderId === so.id) })),
  };
}

export async function ordersOfCustomer(customerId: string): Promise<OrderWithParts[]> {
  return mockData()
    .orders.filter((o) => o.customerId === customerId)
    .sort((a, b) => b.placedAt.localeCompare(a.placedAt))
    .map(withParts);
}

/** The customer's own order. Other people's orders are not found. */
export async function customerOrder(customerId: string, orderNumber: string): Promise<OrderWithParts | undefined> {
  return (await ordersOfCustomer(customerId)).find((o) => o.order.orderNumber === orderNumber);
}

/** A shop's paid orders, latest change first. Sellers don't see orders that still wait for payment. */
export async function ordersOfShop(shopId: string) {
  const { orders, sellerOrders, orderItems } = mockData();
  const paid = orders.filter((o) => o.paidAt);
  return sellerOrders
    .filter((so) => so.shopId === shopId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .flatMap((so) => {
      const order = paid.find((o) => o.id === so.orderId);
      return order ? [{ sellerOrder: so, order, items: orderItems.filter((i) => i.sellerOrderId === so.id) }] : [];
    });
}

/** Sellers see where to send an order until some weeks after delivery, and never for cancelled orders. */
export function buyerContactFor(so: SellerOrder, order: Order): Order["shippingAddress"] | undefined {
  if (["PENDING_PAYMENT", "CANCELLED", "REFUNDED"].includes(so.status)) return undefined;
  if (so.completedAt && daysSince(so.completedAt) > BUYER_DATA_VISIBLE_DAYS) return undefined;
  return order.shippingAddress;
}
