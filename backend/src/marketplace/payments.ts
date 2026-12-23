import { database, transaction } from "../database/client";
import { UserError } from "../errors";
import { MS, SELLER_ACCEPT_DEADLINE_DAYS } from "../rules";
import { cancelUnpaid } from "./checkout";
import { isDuplicate } from "./flow";
import { audit, notify } from "./messages";
import { rupees } from "./money";
import { toOrder, toSellerOrder } from "./rows";

// Bank transfers, checked by hand: customers send a payment slip on WhatsApp and an admin records the result.

const NOT_WAITING = "This order isn’t waiting for payment any more.";

export async function paymentsOverview() {
  const db = database();
  const [waiting, toRefund, confirmed] = await Promise.all([
    // Oldest first: those customers have waited longest.
    db.order.findMany({
      where: { paymentStatus: "PENDING" },
      orderBy: { placedAt: "asc" },
      include: { sellerOrders: { orderBy: { id: "asc" }, include: { items: { orderBy: { id: "asc" } } } } },
    }),
    // Paid, then cancelled: the customer gets this money back.
    db.sellerOrder.findMany({
      where: { status: "CANCELLED", order: { paidAt: { not: null } } },
      orderBy: { updatedAt: "asc" },
      include: { order: true, shop: { select: { name: true } } },
    }),
    db.order.findMany({ where: { paymentReference: { not: null } }, orderBy: { paidAt: "desc" }, take: 50 }),
  ]);
  return {
    waiting: waiting.map(({ sellerOrders, ...order }) => ({
      order: toOrder(order),
      isLate: Boolean(order.expiresAt && order.expiresAt < new Date()),
      items: sellerOrders
        .flatMap((so) => so.items)
        .map((i) => `${i.quantity} × ${i.productTitle}`)
        .join(", "),
    })),
    toRefund: toRefund.map(({ order, shop, ...so }) => ({
      so: toSellerOrder(so),
      order: toOrder(order),
      shopName: shop.name,
    })),
    confirmed: confirmed.map(toOrder),
  };
}

/** An admin saw the money in the bank account: the order is paid and goes to the makers. Returns its number. */
export async function confirmPayment(adminId: string, orderId: string, bankReference: string): Promise<string> {
  const reference = bankReference.toUpperCase();
  try {
    return await transaction(async (tx) => {
      const order = await tx.order.findUnique({ where: { id: orderId } });
      if (!order) throw new UserError("Order not found.");
      const now = new Date();
      const { count } = await tx.order.updateMany({
        where: { id: orderId, paymentStatus: "PENDING" },
        data: { paymentStatus: "PAID", paidAt: now, paymentReference: reference },
      });
      if (!count) throw new UserError(NOT_WAITING);
      await tx.sellerOrder.updateMany({
        where: { orderId },
        data: {
          status: "NEW",
          updatedAt: now,
          acceptDeadlineAt: new Date(now.getTime() + SELLER_ACCEPT_DEADLINE_DAYS * MS.day),
        },
      });
      for (const so of await tx.sellerOrder.findMany({ where: { orderId }, include: { shop: true } }))
        await notify(tx, so.shop.ownerId, {
          type: "order.new",
          title: `New order ${order.orderNumber} to accept`,
          href: `/seller/orders/${so.id}`,
          email: {
            text: [
              `You have a new paid order worth ${rupees(so.subtotalCents)}.`,
              `Please accept it within ${SELLER_ACCEPT_DEADLINE_DAYS} days. After that it is cancelled and the customer gets their money back.`,
            ],
            label: "Open the order",
          },
        });
      await notify(tx, order.customerId, {
        type: "order.paid",
        title: `We received your payment for ${order.orderNumber}`,
        href: `/account/orders/${order.orderNumber}`,
        email: {
          text: [
            `Thank you. ${rupees(order.totalCents)} has arrived.`,
            "Each maker now accepts their part of the order, then sends it. We’ll tell you at each step.",
          ],
          label: "View your order",
        },
      });
      await audit(tx, adminId, "order.paid", "ORDER", orderId, {
        reason: `Bank reference ${reference}, ${rupees(order.totalCents)}`,
        before: "PENDING",
        after: "PAID",
      });
      return order.orderNumber;
    });
  } catch (error) {
    if (!isDuplicate(error)) throw error;
    const used = await database().order.findUnique({ where: { paymentReference: reference } });
    throw new UserError("Check the slip again.", { reference: `Already used for order ${used?.orderNumber}.` });
  }
}

/** An admin cancels an order nobody paid for. Returns its number. */
export async function cancelUnpaidOrder(adminId: string, orderId: string, reason: string): Promise<string> {
  const order = await database().order.findUnique({ where: { id: orderId } });
  if (!order) throw new UserError("Order not found.");
  if (!(await cancelUnpaid(orderId, adminId, reason))) throw new UserError(NOT_WAITING);
  return order.orderNumber;
}

/** An admin sent the money back for a paid order that was cancelled. */
export async function recordRefund(adminId: string, sellerOrderId: string, reference: string): Promise<void> {
  await transaction(async (tx) => {
    const { count } = await tx.sellerOrder.updateMany({
      where: { id: sellerOrderId, status: "CANCELLED", order: { paidAt: { not: null } } },
      data: { status: "REFUNDED", refundReference: reference, updatedAt: new Date() },
    });
    if (!count) throw new UserError("There’s nothing to refund on this order.");
    const so = await tx.sellerOrder.findUniqueOrThrow({ where: { id: sellerOrderId } });
    // The order's row is locked first, so two refunds at once can't both think the other isn't done.
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${so.orderId} FOR UPDATE`;
    const left = await tx.sellerOrder.count({ where: { orderId: so.orderId, status: { not: "REFUNDED" } } });
    const order = await tx.order.update({
      where: { id: so.orderId },
      data: { paymentStatus: left ? "PARTIALLY_REFUNDED" : "REFUNDED" },
    });
    const amount = rupees(so.subtotalCents + so.shippingCents);
    await notify(tx, order.customerId, {
      type: "order.refunded",
      title: `We sent back ${amount} for ${order.orderNumber}`,
      href: `/account/orders/${order.orderNumber}`,
      email: { text: ["Bank transfers usually arrive within 1 to 2 working days."], label: "View your order" },
    });
    await audit(tx, adminId, "order.refunded", "ORDER", order.id, { reason: `Bank reference ${reference}, ${amount}` });
  });
}
