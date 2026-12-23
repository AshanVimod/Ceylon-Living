import { database, transaction } from "../database/client";
import type { Prisma, SellerOrderStatus } from "../database/generated/client";
import { UserError } from "../errors";
import { BUYER_DATA_VISIBLE_DAYS, MS } from "../rules";
import { assertChanged, assertMove, type Flow } from "./flow";
import { audit, notify, notifyAdmins } from "./messages";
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
