import "server-only";
import type { Order } from "@/lib/types";
import { mockData } from "@/mocks/db";

// Bank transfers, checked by hand: customers send a payment slip on WhatsApp and an admin records the result.

const byDate = (a?: string, b?: string) => (b ?? "").localeCompare(a ?? "");

export async function paymentsOverview() {
  const { orders, sellerOrders, orderItems, shops } = mockData();
  const now = new Date().toISOString();
  const partsOf = (order: Order) => sellerOrders.filter((so) => so.orderId === order.id);
  return {
    /** Oldest first: those customers have waited longest. */
    waiting: orders
      .filter((o) => o.paymentStatus === "PENDING")
      .sort((a, b) => a.placedAt.localeCompare(b.placedAt))
      .map((order) => ({
        order,
        isLate: Boolean(order.expiresAt && order.expiresAt < now),
        items: orderItems
          .filter((i) => partsOf(order).some((so) => so.id === i.sellerOrderId))
          .map((i) => `${i.quantity} × ${i.productTitle}`)
          .join(", "),
      })),
    /** Paid, then cancelled by the maker: the customer gets this money back. */
    toRefund: sellerOrders
      .filter((so) => so.status === "CANCELLED")
      .flatMap((so) => {
        const order = orders.find((o) => o.id === so.orderId && o.paidAt);
        return order ? [{ so, order, shopName: shops.find((s) => s.id === so.shopId)?.name ?? "" }] : [];
      }),
    /** Payments an admin confirmed, latest first. */
    confirmed: orders
      .filter((o) => o.paymentReference)
      .sort((a, b) => byDate(a.paidAt, b.paidAt))
      .slice(0, 50),
  };
}
