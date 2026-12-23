import Link from "next/link";
import { Suspense } from "react";
import { EmptyState, PageTitle } from "@/components/layout/area-shell";
import { DataTable, Td } from "@/components/ui/data-table";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDate, formatLkr, formatTime } from "@/lib/format";
import { paymentsOverview } from "@/services/payments";
import { requireRole } from "@/services/session";
import { CancelUnpaidButton, PaymentReceivedButton, RefundSentButton } from "./payment-actions";

export const metadata = { title: "Payments" };

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-10">
      <h2 className="mb-4 text-2xl">{title}</h2>
      {children}
    </section>
  );
}

function OrderLink({ order }: { order: { id: string; orderNumber: string } }) {
  return (
    <Link href={`/admin/orders/${order.id}`} className="font-semibold underline-offset-4 hover:underline">
      {order.orderNumber}
    </Link>
  );
}

async function Payments() {
  await requireRole(["ADMIN"], "/admin/payments");
  const { waiting, toRefund, confirmed } = await paymentsOverview();
  return (
    <>
      <Section title="Waiting for payment">
        {waiting.length ? (
          <DataTable caption="Orders waiting for payment" headers={["Order", "Customer", "Amount", "Pay by", ""]}>
            {waiting.map(({ order, items, isLate }) => (
              <tr key={order.id}>
                <Td>
                  <OrderLink order={order} />
                  <span className="block text-sm text-ink-soft">{items}</span>
                </Td>
                <Td>
                  {order.shippingAddress.recipientName}
                  <span className="block text-sm text-ink-soft">{order.shippingAddress.phone}</span>
                </Td>
                <Td className="font-semibold tabular-nums">{formatLkr(order.totalCents)}</Td>
                <Td>
                  {order.expiresAt ? `${formatDate(order.expiresAt)}, ${formatTime(order.expiresAt)}` : "No time set"}
                  {isLate ? <span className="block text-sm font-semibold text-lacquer">Late</span> : null}
                </Td>
                <Td>
                  <div className="flex flex-wrap justify-end gap-2">
                    <PaymentReceivedButton
                      orderId={order.id}
                      orderNumber={order.orderNumber}
                      amount={formatLkr(order.totalCents)}
                    />
                    <CancelUnpaidButton orderId={order.id} orderNumber={order.orderNumber} />
                  </div>
                </Td>
              </tr>
            ))}
          </DataTable>
        ) : (
          <EmptyState title="Nothing waiting" text="New orders appear here until you confirm the bank transfer." />
        )}
      </Section>

      <Section title="Refunds to send">
        {toRefund.length ? (
          <DataTable caption="Cancelled orders to refund" headers={["Order", "Why", "Amount", ""]}>
            {toRefund.map(({ so, order, shopName }) => (
              <tr key={so.id}>
                <Td>
                  <OrderLink order={order} />
                  <span className="block text-sm text-ink-soft">{shopName}</span>
                </Td>
                <Td>{so.cancelReason ?? "No reason given"}</Td>
                <Td className="tabular-nums">{formatLkr(so.subtotalCents + so.shippingCents)}</Td>
                <Td>
                  <RefundSentButton
                    sellerOrderId={so.id}
                    orderNumber={order.orderNumber}
                    amount={formatLkr(so.subtotalCents + so.shippingCents)}
                  />
                </Td>
              </tr>
            ))}
          </DataTable>
        ) : (
          <EmptyState title="Nothing to refund" text="Paid orders that a maker or an admin cancelled appear here." />
        )}
      </Section>

      <Section title="Confirmed payments">
        {confirmed.length ? (
          <DataTable
            caption="Confirmed payments"
            headers={["Order", "Amount", "Bank reference", "Confirmed", "Status"]}
          >
            {confirmed.map((order) => (
              <tr key={order.id}>
                <Td>
                  <OrderLink order={order} />
                </Td>
                <Td className="tabular-nums">{formatLkr(order.totalCents)}</Td>
                <Td>{order.paymentReference}</Td>
                <Td>{formatDate(order.paidAt!)}</Td>
                <Td>
                  <StatusBadge
                    status={order.paymentStatus === "PAID" ? "APPROVED" : "REFUNDED"}
                    label={
                      order.paymentStatus === "PAID"
                        ? "Paid"
                        : order.paymentStatus === "REFUNDED"
                          ? "Refunded"
                          : "Partly refunded"
                    }
                  />
                </Td>
              </tr>
            ))}
          </DataTable>
        ) : (
          <EmptyState title="None yet" text="Payments you confirm are listed here with their bank reference." />
        )}
      </Section>
    </>
  );
}

export default function AdminPaymentsPage() {
  return (
    <>
      <PageTitle
        title="Payments"
        description="Customers pay by bank transfer and send the slip on WhatsApp. Check the bank, then confirm here."
      />
      <Suspense fallback={<div className="skeleton h-64 rounded-lg" aria-busy="true" />}>
        <Payments />
      </Suspense>
    </>
  );
}
