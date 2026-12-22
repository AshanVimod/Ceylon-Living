import Link from "next/link";
import { Suspense } from "react";
import { EmptyState, PageTitle } from "@/components/layout/area-shell";
import { DataTable, Td } from "@/components/ui/data-table";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDate, formatLkr } from "@/lib/format";
import { ordersOfShop } from "@/services/orders";
import { sellerContext } from "@/services/shops";

export const metadata = { title: "Orders" };

const ORDER: Record<string, number> = {
  NEW: 0,
  ACCEPTED: 1,
  IN_PROGRESS: 2,
  DISPATCHED: 3,
  COMPLETED: 4,
  CANCELLED: 5,
  REFUNDED: 6,
};

async function Orders() {
  const { shop } = await sellerContext("/seller/orders");
  const orders = (await ordersOfShop(shop.id)).sort(
    (a, b) => (ORDER[a.sellerOrder.status] ?? 9) - (ORDER[b.sellerOrder.status] ?? 9),
  );
  if (!orders.length)
    return <EmptyState title="No orders yet" text="New orders appear here. Accept them within 3 days." />;
  return (
    <DataTable caption="Your orders" headers={["Order", "Items", "Total", "Placed", "Status"]}>
      {orders.map(({ sellerOrder: so, order, items }) => {
        return (
          <tr key={so.id}>
            <Td>
              <Link href={`/seller/orders/${so.id}`} className="font-semibold text-forest underline underline-offset-4">
                {order.orderNumber}
              </Link>
            </Td>
            <Td>{items.map((i) => `${i.quantity} × ${i.productTitle}`).join(", ")}</Td>
            <Td className="tabular-nums">{formatLkr(so.subtotalCents + so.shippingCents)}</Td>
            <Td>{formatDate(order.placedAt)}</Td>
            <Td>
              <StatusBadge status={so.status} />
            </Td>
          </tr>
        );
      })}
    </DataTable>
  );
}

export default function SellerOrdersPage() {
  return (
    <>
      <PageTitle title="Orders" description="New orders first. You only see orders for your own shop." />
      <Suspense fallback={<div className="skeleton h-64 rounded-lg" aria-busy="true" />}>
        <Orders />
      </Suspense>
    </>
  );
}
