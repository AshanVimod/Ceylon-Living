import { database, transaction, type Tx } from "../database/client";
import { UserError } from "../errors";
import { MS, ORDERS_BEFORE_CHECK, PAYMENT_CHECK_HOURS, PAYMENT_WINDOW_HOURS, shippingForSubtotal } from "../rules";
import { limitUse } from "../security/attempts";
import { requirePerson } from "../security/person-check";
import { isDuplicate } from "./flow";
import { audit, notify } from "./messages";
import { toOrder, toOrderItem, toProduct, withParts, type Product, type ShippingAddress } from "./rows";
import { getFees, getWhatsAppNumber } from "./settings";

// Placing an order. It then waits for a bank transfer that staff check by hand (payments.ts).

/** Order amounts are stored as 32-bit numbers. */
const MAX_TOTAL_CENTS = 2_000_000_000;

export interface CheckoutLine {
  productSlug: string;
  sku: string;
  quantity: number;
  /** What the customer typed, by the key of the item's field. */
  customization: Record<string, string>;
}

export interface Checkout {
  /** Made by the browser when checkout opens. The same key always gives the same order. */
  idempotencyKey: string;
  lines: CheckoutLine[];
  shippingAddress: ShippingAddress;
}

/** Every order holds stock, so a visitor can start only some, and soon has to show they are a person. */
export async function limitOrders(visitor: Headers, check: unknown): Promise<void> {
  if ((await limitUse("order", visitor)) > ORDERS_BEFORE_CHECK) await requirePerson(check, visitor);
}

/** The personal details of one item, by label, checked against what the item asks for. */
function checkCustomization({ title, customization: fields = [] }: Product, values: Record<string, string>) {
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

/** Prices and options come from the database, never from the browser. */
async function readLines(tx: Tx, lines: CheckoutLine[]) {
  const rows = await tx.product.findMany({
    where: { slug: { in: lines.map((l) => l.productSlug) }, status: "ACTIVE", shop: { status: "ACTIVE" } },
    include: withParts,
  });
  const products = new Map(rows.map((row) => [row.slug, toProduct(row)]));
  return lines.map((line) => {
    const product = products.get(line.productSlug);
    const variant = product?.variants.find((v) => v.sku === line.sku);
    if (!product || !variant)
      throw new UserError("Something in your order is no longer for sale. Remove it and try again.");
    return {
      product,
      variant,
      quantity: line.quantity,
      customization: checkCustomization(product, line.customization),
    };
  });
}
type Line = Awaited<ReturnType<typeof readLines>>[number];

/** Takes the items out of stock. Two people can't both get the last one: the second finds too few left. */
async function takeStock(tx: Tx, lines: Line[]): Promise<void> {
  const wanted = new Map<string, Line>();
  for (const line of lines) {
    if (line.product.type !== "READY_TO_SHIP") continue; // made after it is ordered
    const key = `${line.product.id}|${line.variant.sku}`;
    wanted.set(key, { ...line, quantity: line.quantity + (wanted.get(key)?.quantity ?? 0) });
  }
  // Always in the same order, so two orders for the same items never wait for each other.
  for (const [, { product, variant, quantity }] of [...wanted].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const where = { productId: product.id, sku: variant.sku };
    const { count } = await tx.productVariant.updateMany({
      where: { ...where, stock: { gte: quantity } },
      data: { stock: { decrement: quantity } },
    });
    if (count) continue;
    const left = (await tx.productVariant.findFirst({ where }))?.stock;
    throw new UserError(
      left ? `Only ${left} left of ${product.title}.` : `${product.title} is sold out in this option.`,
    );
  }
}

async function nextOrderNumber(tx: Tx): Promise<string> {
  const [row] = await tx.$queryRaw<{ number: bigint }[]>`SELECT nextval('order_numbers') AS number`;
  return `CM-${new Date().getFullYear()}-${String(row!.number).padStart(6, "0")}`;
}

/** Saves an order that waits for payment, and returns its private id. */
export async function placeOrder(input: Checkout, customerId?: string): Promise<string> {
  const orderId = `order_${input.idempotencyKey}`;
  const exists = async () => (await database().order.count({ where: { id: orderId } })) > 0;
  if (await exists()) return orderId;
  if (!(await getWhatsAppNumber())) throw new UserError("We can’t take orders right now. Please try again later.");
  try {
    await transaction(async (tx) => {
      const lines = await readLines(tx, input.lines);
      await takeStock(tx, lines);
      const fees = await getFees(tx);

      const shops = [...Map.groupBy(lines, (l) => l.product.shopId)].map(([shopId, shopLines]) => {
        const subtotalCents = shopLines.reduce((sum, l) => sum + l.variant.priceCents * l.quantity, 0);
        return { shopId, lines: shopLines, subtotalCents, shippingCents: shippingForSubtotal(subtotalCents, fees) };
      });
      const subtotalCents = shops.reduce((sum, s) => sum + s.subtotalCents, 0);
      const shippingCents = shops.reduce((sum, s) => sum + s.shippingCents, 0);
      const totalCents = subtotalCents + shippingCents;
      if (totalCents > MAX_TOTAL_CENTS) throw new UserError("This order is too large. Split it into smaller orders.");

      const now = new Date();
      await tx.order.create({
        data: {
          id: orderId,
          orderNumber: await nextOrderNumber(tx),
          customerId,
          shippingAddress: { ...input.shippingAddress },
          subtotalCents,
          shippingCents,
          totalCents,
          placedAt: now,
          paymentStatus: "PENDING",
          expiresAt: new Date(now.getTime() + PAYMENT_WINDOW_HOURS * MS.hour),
        },
      });
      await tx.sellerOrder.createMany({
        data: shops.map((s, i) => ({
          id: `so_${input.idempotencyKey}_${i}`,
          orderId,
          shopId: s.shopId,
          status: "PENDING_PAYMENT" as const,
          subtotalCents: s.subtotalCents,
          shippingCents: s.shippingCents,
          commissionRateBps: fees.commissionRateBps,
          updatedAt: now,
        })),
      });
      await tx.orderItem.createMany({
        data: shops.flatMap((s, i) =>
          s.lines.map((line, j) => ({
            id: `item_${input.idempotencyKey}_${i}_${j}`,
            sellerOrderId: `so_${input.idempotencyKey}_${i}`,
            productId: line.product.id,
            variantSku: line.variant.sku,
            productTitle: line.product.title,
            variantLabel: line.variant.label,
            unitPriceCents: line.variant.priceCents,
            quantity: line.quantity,
            customization: line.customization,
            stockReserved: line.product.type === "READY_TO_SHIP",
          })),
        ),
      });
    });
  } catch (error) {
    // The same request arrived twice at once, and the other one saved it.
    if (!(isDuplicate(error) || error instanceof UserError) || !(await exists())) throw error;
  }
  return orderId;
}

/** An order by its private id (never by its number, which is easy to guess). */
export async function findPlacedOrder(orderId: string) {
  const row = await database().order.findUnique({
    where: { id: orderId },
    include: {
      sellerOrders: {
        orderBy: { id: "asc" },
        include: {
          shop: { select: { name: true } },
          items: {
            orderBy: { id: "asc" },
            include: { product: { include: { _count: { select: { variants: true } } } } },
          },
        },
      },
    },
  });
  if (!row) return undefined;
  const { sellerOrders, ...order } = row;
  return {
    order: toOrder(order),
    shops: sellerOrders.map((so) => ({
      name: so.shop.name,
      shippingCents: so.shippingCents,
      items: so.items.map(({ product, ...item }) => ({
        ...toOrderItem(item),
        /** The size or colour, for items that come in several. */
        option: product._count.variants > 1 ? item.variantLabel : undefined,
      })),
    })),
  };
}

/**
 * Cancels an order nobody paid for and puts its items back in stock. False when it isn't waiting any more, so a
 * payment confirmed at the same moment wins or loses as a whole. `adminId` is null when the site does it by itself.
 */
export async function cancelUnpaid(orderId: string, adminId: string | null, reason: string): Promise<boolean> {
  return transaction(async (tx) => {
    const { count } = await tx.order.updateMany({
      where: { id: orderId, paymentStatus: "PENDING" },
      data: { paymentStatus: "EXPIRED" },
    });
    if (!count) return false;
    await tx.sellerOrder.updateMany({
      where: { orderId },
      data: { status: "CANCELLED", cancelReason: reason, updatedAt: new Date() },
    });
    await returnStock(tx, { orderId });
    const order = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
    await notify(tx, order.customerId, {
      type: "order.cancelled",
      title: `Your order ${order.orderNumber} was cancelled`,
      href: `/account/orders/${order.orderNumber}`,
      email: {
        text: [
          `Reason: ${reason}`,
          "If you did pay, send us your payment slip on WhatsApp and we’ll sort it out. You can order again at any time.",
        ],
        label: "View your order",
      },
    });
    await audit(tx, adminId, "order.cancelled", "ORDER", orderId, { reason, before: "PENDING", after: "EXPIRED" });
    return true;
  });
}

/** Puts the items of a cancelled order back in stock. */
export async function returnStock(tx: Tx, sellerOrder: { id: string } | { orderId: string }): Promise<void> {
  const items = await tx.orderItem.findMany({
    where: { sellerOrder, stockReserved: true },
    orderBy: [{ productId: "asc" }, { variantSku: "asc" }],
  });
  for (const item of items)
    await tx.productVariant.updateMany({
      // The label too: if the seller changed the options since, the number may now mean something else.
      where: { productId: item.productId, sku: item.variantSku, label: item.variantLabel },
      data: { stock: { increment: item.quantity } },
    });
}

/** Orders whose time to pay is over, and the extra time to check their slip too. */
export async function unpaidOrderIds(now: Date): Promise<string[]> {
  const rows = await database().order.findMany({
    where: { paymentStatus: "PENDING", expiresAt: { lt: new Date(now.getTime() - PAYMENT_CHECK_HOURS * MS.hour) } },
    select: { id: true },
  });
  return rows.map((row) => row.id);
}
