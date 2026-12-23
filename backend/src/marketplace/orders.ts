import { database, transaction } from "../database/client";
import type { Prisma, SellerOrderStatus } from "../database/generated/client";
import { UserError } from "../errors";
import { BUYER_DATA_VISIBLE_DAYS, MS } from "../rules";
import { assertChanged, assertMove, type Flow } from "./flow";
import { returnStock } from "./checkout";
import { audit, notify, notifyAdmins } from "./messages";
import { rupees } from "./money";
import { toOrder, toOrderItem, toSellerOrder } from "./rows";
import { ownShop } from "./shops";

// Orders after they are placed: what customers and sellers see of them, and each step to delivery.

/** Not delivered, cancelled or refunded yet. */
export const OPEN_STATUSES: SellerOrderStatus[] = ["PENDING_PAYMENT", "NEW", "ACCEPTED", "IN_PROGRESS", "DISPATCHED"];

const SELLER_FLOW: Flow<SellerOrderStatus> = {
  NEW: ["ACCEPTED", "CANCELLED"],
  ACCEPTED: ["IN_PROGRESS", "DISPATCHED", "CANCELLED"],
  IN_PROGRESS: ["DISPATCHED", "CANCELLED"],
};

const withItems = { sellerOrders: { orderBy: { id: "asc" }, include: { items: { orderBy: { id: "asc" } } } } } as const;

function withSellerOrders({ sellerOrders, ...order }: Prisma.OrderGetPayload<{ include: typeof withItems }>) {
  return {
    order: toOrder(order),
    sellerOrders: sellerOrders.map(({ items, ...so }) => ({
      sellerOrder: toSellerOrder(so),
      items: items.map(toOrderItem),
    })),
  };
}

export async function ordersOfCustomer(customerId: string) {
  const rows = await database().order.findMany({
    where: { customerId },
    orderBy: [{ placedAt: "desc" }, { id: "asc" }],
    include: withItems,
  });
  return rows.map(withSellerOrders);
}

/** The customer's own order. Other people's orders are not found. */
export async function customerOrder(customerId: string, orderNumber: string) {
  const row = await database().order.findFirst({ where: { customerId, orderNumber }, include: withItems });
  return row ? withSellerOrders(row) : undefined;
}

/** A shop's paid orders, latest change first. Sellers don't see orders that still wait for payment. */
export async function ordersOfShop(shopId: string) {
  const rows = await database().sellerOrder.findMany({
    where: { shopId, order: { paidAt: { not: null } } },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    include: { order: true, items: { orderBy: { id: "asc" } } },
  });
  return rows.map(({ order, items, ...so }) => {
    const sellerOrder = toSellerOrder(so);
    // The address leaves this file only while the seller needs it to send the parcel.
    const old = so.completedAt && Date.now() - so.completedAt.getTime() > BUYER_DATA_VISIBLE_DAYS * MS.day;
    const { shippingAddress, ...rest } = toOrder(order);
    return {
      sellerOrder,
      order: rest,
      buyer: old || ["CANCELLED", "REFUNDED"].includes(so.status) ? undefined : shippingAddress,
      items: items.map(toOrderItem),
    };
  });
}

export type OrderMove =
  | { sellerOrderId: string; to: "ACCEPTED" | "IN_PROGRESS" }
  | { sellerOrderId: string; to: "DISPATCHED"; courierName: string; trackingRef?: string }
  | { sellerOrderId: string; to: "CANCELLED"; reason: string };

/** The seller accepts, makes, sends or cancels an order of their own shop. */
export async function moveOrder(sellerId: string, move: OrderMove): Promise<void> {
  await transaction(async (tx) => {
    const shop = await ownShop(tx, sellerId);
    const so = await tx.sellerOrder.findUnique({
      where: { id: move.sellerOrderId, shopId: shop.id },
      include: { order: true },
    });
    if (!so || so.status === "PENDING_PAYMENT") throw new UserError("Order not found.");
    assertMove(SELLER_FLOW, so.status, move.to, "order");
    const now = new Date();
    assertChanged(
      await tx.sellerOrder.updateMany({
        where: { id: so.id, status: so.status },
        data: {
          status: move.to,
          updatedAt: now,
          ...(move.to === "ACCEPTED" && { acceptedAt: now }),
          ...(move.to === "DISPATCHED" && {
            courierName: move.courierName,
            trackingRef: move.trackingRef,
            dispatchedAt: now,
          }),
          ...(move.to === "CANCELLED" && { cancelReason: move.reason }),
        },
      }),
    );
    const { orderNumber, customerId } = so.order;
    const what = {
      ACCEPTED: "was accepted by the maker",
      IN_PROGRESS: "is being made",
      DISPATCHED: "is on its way",
      CANCELLED: "was cancelled",
    }[move.to];
    const text =
      move.to === "ACCEPTED"
        ? ["The maker is getting it ready. We’ll tell you when it’s on its way."]
        : move.to === "DISPATCHED"
          ? [
              `Courier: ${move.courierName}.${move.trackingRef ? ` Tracking number: ${move.trackingRef}.` : ""}`,
              "When it arrives, please confirm delivery on your order page.",
            ]
          : move.to === "CANCELLED"
            ? [`The maker’s reason: ${move.reason}`, "We’ll send your money back by bank transfer."]
            : undefined;
    await notify(tx, customerId, {
      type: `order.${move.to.toLowerCase()}`,
      title: `Your order ${orderNumber} from ${shop.name} ${what}`,
      href: `/account/orders/${orderNumber}`,
      email: text && { text, label: "View your order" },
    });
    if (move.to === "CANCELLED")
      await notifyAdmins(tx, {
        type: "order.refund_needed",
        title: `${shop.name} cancelled ${orderNumber}: send the money back`,
        href: "/admin/payments",
      });
  });
}

const PAGE = 50;

/** Every order for the admins, newest first: by number, name, phone or bank reference, and by the state of a part. */
export async function searchOrders({ q, status, page = 1 }: { q?: string; status?: SellerOrderStatus; page?: number }) {
  const phone = q?.replace(/[\s-]/g, "").replace(/^(\+?94|0)/, "");
  const text = q?.replace(/[\\%_]/g, "\\$&"); // these characters would match anything
  const where: Prisma.OrderWhereInput = {
    ...(status && { sellerOrders: { some: { status } } }),
    ...(text && {
      OR: [
        { orderNumber: { contains: text, mode: "insensitive" } },
        { paymentReference: { contains: text, mode: "insensitive" } },
        { shippingAddress: { path: ["recipientName"], string_contains: text, mode: "insensitive" } },
        ...(phone && /^\d{4,}$/.test(phone) ? [{ shippingAddress: { path: ["phone"], string_contains: phone } }] : []),
      ],
    }),
  };
  const [total, rows] = await Promise.all([
    database().order.count({ where }),
    database().order.findMany({
      where,
      orderBy: [{ placedAt: "desc" }, { id: "asc" }],
      skip: (page - 1) * PAGE,
      take: PAGE,
      include: { sellerOrders: { orderBy: { id: "asc" }, include: { shop: { select: { name: true } } } } },
    }),
  ]);
  return {
    total,
    pages: Math.max(1, Math.ceil(total / PAGE)),
    orders: rows.map(({ sellerOrders, ...order }) => ({
      order: toOrder(order),
      parts: sellerOrders.map((so) => ({ id: so.id, status: so.status, shopName: so.shop.name })),
    })),
  };
}

/** One order with everything about it, for the admins. */
export async function findOrderForAdmin(orderId: string) {
  const row = await database().order.findUnique({
    where: { id: orderId },
    include: {
      sellerOrders: {
        orderBy: { id: "asc" },
        include: { items: { orderBy: { id: "asc" } }, shop: { select: { name: true } } },
      },
    },
  });
  if (!row) return undefined;
  const { sellerOrders, ...order } = row;
  return {
    order: toOrder(order),
    parts: sellerOrders.map(({ items, shop, ...so }) => ({
      sellerOrder: toSellerOrder(so),
      shopName: shop.name,
      items: items.map(toOrderItem),
    })),
  };
}

const PAID_AND_OPEN: SellerOrderStatus[] = ["NEW", "ACCEPTED", "IN_PROGRESS", "DISPATCHED", "COMPLETED"];

/** Whether an admin can still cancel this part: it is paid for, and the maker didn't get the money yet. */
export const canCancelPaid = (so: { status: SellerOrderStatus; payoutId?: string | null }): boolean =>
  PAID_AND_OPEN.includes(so.status) && !so.payoutId;

/**
 * An admin cancels one shop's part of a paid order, at any step until the maker is paid out. The refund then waits on
 * the Payments page.
 */
export async function cancelPaidOrder(
  adminId: string,
  { sellerOrderId, reason, restock }: { sellerOrderId: string; reason: string; restock: boolean },
): Promise<string> {
  return transaction(async (tx) => {
    const so = await tx.sellerOrder.findUnique({
      where: { id: sellerOrderId },
      include: { order: true, shop: true },
    });
    if (!so) throw new UserError("Order not found.");
    // Payouts lock the shop too, so an order is either cancelled or paid out, never both.
    await tx.$queryRaw`SELECT id FROM shops WHERE id = ${so.shopId} FOR UPDATE`;
    const { payoutId } = await tx.sellerOrder.findUniqueOrThrow({ where: { id: so.id } });
    if (payoutId) throw new UserError("The maker’s payout already includes this order, so it can’t be cancelled.");
    if (!canCancelPaid(so)) throw new UserError("This order can’t be cancelled any more.");
    assertChanged(
      await tx.sellerOrder.updateMany({
        where: { id: so.id, status: so.status, payoutId: null },
        data: { status: "CANCELLED", cancelReason: reason, updatedAt: new Date() },
      }),
    );
    if (restock) await returnStock(tx, { id: so.id });
    const { orderNumber, customerId } = so.order;
    const amount = rupees(so.subtotalCents + so.shippingCents);
    await notify(tx, customerId, {
      type: "order.cancelled",
      title: `Your order ${orderNumber} from ${so.shop.name} was cancelled`,
      href: `/account/orders/${orderNumber}`,
      email: {
        text: [`Reason: ${reason}`, `We’ll send ${amount} back to you by bank transfer.`],
        label: "View your order",
      },
    });
    await notify(tx, so.shop.ownerId, {
      type: "order.cancelled",
      title: `CeyLiving cancelled ${orderNumber}`,
      href: `/seller/orders/${so.id}`,
      email: {
        text: [
          `Reason: ${reason}`,
          so.status === "DISPATCHED" || so.status === "COMPLETED"
            ? "You won’t be paid for this order. Contact us if you have a question."
            : "Please don’t send it. If you already have, tell us right away.",
        ],
        label: "Open the order",
      },
    });
    await audit(tx, adminId, "order.cancelled", "ORDER", so.orderId, {
      reason,
      before: { shop: so.shop.name, status: so.status },
      after: { status: "CANCELLED", refund: amount, backInStock: restock },
    });
    return orderNumber;
  });
}

/** The customer says the parcel arrived. They can review the items after that. */
export async function confirmDelivery(customerId: string, sellerOrderId: string): Promise<void> {
  const so = await database().sellerOrder.findFirst({ where: { id: sellerOrderId, order: { customerId } } });
  if (!so) throw new UserError("Order not found.");
  assertMove({ DISPATCHED: ["COMPLETED"] }, so.status, "COMPLETED", "order");
  if (!(await complete(sellerOrderId, false))) assertChanged({ count: 0 });
}

/** Marks a sent order as delivered. False when it isn't on its way (any more). */
async function complete(id: string, automatic: boolean): Promise<boolean> {
  return transaction(async (tx) => {
    const now = new Date();
    const { count } = await tx.sellerOrder.updateMany({
      where: { id, status: "DISPATCHED" },
      data: { status: "COMPLETED", completedAt: now, updatedAt: now },
    });
    if (!count) return false;
    const { order, shop } = await tx.sellerOrder.findUniqueOrThrow({
      where: { id },
      include: { order: true, shop: true },
    });
    await notify(tx, shop.ownerId, {
      type: "order.completed",
      title: `${order.orderNumber} was delivered`,
      href: `/seller/orders/${id}`,
    });
    if (automatic) {
      await notify(tx, order.customerId, {
        type: "order.completed",
        title: `We marked ${order.orderNumber} from ${shop.name} as delivered`,
        href: `/account/orders/${order.orderNumber}`,
        email: {
          text: [
            "It was sent a week ago. If it hasn’t arrived, contact us and we’ll help.",
            "If it has, how was it? A short review helps the maker and other customers.",
          ],
          label: "View your order",
        },
      });
      await audit(tx, null, "order.completed", "SELLER_ORDER", id, { reason: "Sent a week ago, not confirmed" });
    }
    return true;
  });
}

/** Completes sent orders the customer never confirmed. */
export async function completeOldDispatches(before: Date): Promise<number> {
  const rows = await database().sellerOrder.findMany({
    where: { status: "DISPATCHED", dispatchedAt: { lt: before } },
    select: { id: true },
  });
  let done = 0;
  for (const { id } of rows) if (await complete(id, true)) done++;
  return done;
}

/** Cancels paid orders the maker didn't accept in time. The customer gets their money back. */
export async function cancelUnaccepted(now: Date): Promise<number> {
  const rows = await database().sellerOrder.findMany({
    where: { status: "NEW", acceptDeadlineAt: { lt: now } },
    include: { order: true, shop: true },
  });
  const cancelReason = "The maker didn’t accept the order in time.";
  let done = 0;
  for (const { id, order, shop } of rows)
    await transaction(async (tx) => {
      const { count } = await tx.sellerOrder.updateMany({
        where: { id, status: "NEW" },
        data: { status: "CANCELLED", cancelReason, updatedAt: new Date() },
      });
      if (!count) return;
      done++;
      await notify(tx, order.customerId, {
        type: "order.cancelled",
        title: `Your order ${order.orderNumber} from ${shop.name} was cancelled`,
        href: `/account/orders/${order.orderNumber}`,
        email: { text: [cancelReason, "We’ll send your money back by bank transfer."], label: "View your order" },
      });
      await notify(tx, shop.ownerId, {
        type: "order.cancelled",
        title: `${order.orderNumber} was cancelled: it wasn’t accepted in time`,
        href: `/seller/orders/${id}`,
      });
      await notifyAdmins(tx, {
        type: "order.refund_needed",
        title: `${order.orderNumber} wasn’t accepted by ${shop.name}: send the money back`,
        href: "/admin/payments",
      });
      await audit(tx, null, "order.cancelled", "SELLER_ORDER", id, { reason: cancelReason });
    });
  return done;
}
