import Link from "next/link";
import { Suspense } from "react";
import { EmptyState, PageTitle } from "@/components/layout/area-shell";
import { DataTable, FilterLinks, Td } from "@/components/ui/data-table";
import { StatusBadge, statusLabel } from "@/components/ui/status-badge";
import { formatDate, formatLkr } from "@/lib/format";
import { searchOrders } from "@/services/orders";
import { requireRole } from "@/services/session";

export const metadata = { title: "Orders" };

const STATUSES = [
  "PENDING_PAYMENT",
  "NEW",
  "ACCEPTED",
  "IN_PROGRESS",
  "DISPATCHED",
  "COMPLETED",
  "CANCELLED",
  "REFUNDED",
] as const;

const pageLink = "font-semibold text-forest underline underline-offset-4";

async function Orders({ searchParams }: { searchParams: PageProps<"/admin/orders">["searchParams"] }) {
  await requireRole(["ADMIN"], "/admin/orders");
  const sp = await searchParams;
  const status = STATUSES.find((s) => s === sp.status);
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 80) : "";
  const page = /^[1-9]\d{0,4}$/.test(String(sp.page)) ? Number(sp.page) : 1;
  const { orders, total, pages } = await searchOrders({ q, status, page });
  const href = (more: Record<string, string | undefined>) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries({ q, status, ...more })) if (value) params.set(key, value);
    return `/admin/orders?${params}`;
  };
  return (
    <>
      <form role="search" method="get" className="mb-5 flex max-w-md gap-2" action="/admin/orders">
        <label htmlFor="order-q" className="sr-only">
          Find an order by number, name, phone or bank reference
        </label>
        <input
          id="order-q"
          name="q"
          type="search"
          defaultValue={q}
          placeholder="Number, name, phone or bank reference"
          className="h-11 min-w-0 flex-1 rounded-full border border-line bg-paper-raised px-4 focus:border-forest focus:outline-none"
        />
        {status ? <input type="hidden" name="status" value={status} /> : null}
        <button type="submit" className="h-11 rounded-full bg-forest px-5 text-sm font-semibold text-paper">
          Find
        </button>
      </form>
      <FilterLinks
        current={status ?? "ALL"}
        items={[
          { value: "ALL", label: "All", href: href({ status: undefined }) },
          ...STATUSES.map((s) => ({ value: s, label: statusLabel(s), href: href({ status: s }) })),
        ]}
      />
      {orders.length ? (
        <>
          <DataTable caption="Orders" headers={["Order", "Customer", "Total", "Shops"]}>
            {orders.map(({ order, parts }) => (
              <tr key={order.id}>
                <Td>
                  <Link href={`/admin/orders/${order.id}`} className={pageLink}>
                    {order.orderNumber}
                  </Link>
                  <span className="block text-sm text-ink-soft">{formatDate(order.placedAt)}</span>
                </Td>
                <Td>
                  {order.shippingAddress.recipientName}
                  <span className="block text-sm text-ink-soft">{order.shippingAddress.phone}</span>
                </Td>
                <Td className="tabular-nums">{formatLkr(order.totalCents)}</Td>
                <Td>
                  <ul className="space-y-1.5">
                    {parts.map((part) => (
                      <li key={part.id} className="flex flex-wrap items-center gap-2">
                        {part.shopName} <StatusBadge status={part.status} />
                      </li>
                    ))}
                  </ul>
                </Td>
              </tr>
            ))}
          </DataTable>
          <nav aria-label="Pages" className="mt-4 flex flex-wrap items-center gap-5 text-sm">
            <span className="text-ink-soft">
              {total} {total === 1 ? "order" : "orders"}
              {pages > 1 ? `, page ${page} of ${pages}` : ""}
            </span>
            {page > 1 ? (
              <Link href={href({ page: String(page - 1) })} className={pageLink}>
                Newer
              </Link>
            ) : null}
            {page < pages ? (
              <Link href={href({ page: String(page + 1) })} className={pageLink}>
                Older
              </Link>
            ) : null}
          </nav>
        </>
      ) : (
        <EmptyState title="No orders found" text="Try another search or filter." />
      )}
    </>
  );
}

export default function AdminOrdersPage(props: PageProps<"/admin/orders">) {
  return (
    <>
      <PageTitle title="Orders" description="Every order, newest first. Open one to see it all or to cancel it." />
      <Suspense fallback={<div className="skeleton h-64 rounded-lg" aria-busy="true" />}>
        <Orders searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}
