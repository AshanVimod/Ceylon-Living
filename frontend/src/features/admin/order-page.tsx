import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageTitle } from "@/components/layout/area-shell";
import { CustomizationDetails } from "@/components/ui/customization-details";
import { StatusBadge } from "@/components/ui/status-badge";
import { auditActorName, formatDate, formatLkr, formatTime } from "@/lib/format";
import { findUserById, listUsers } from "@/services/accounts";
import { auditLogOf } from "@/services/audit";
import { canCancelPaid, findOrderForAdmin } from "@/services/orders";
import { requireRole } from "@/services/session";
import { CancelPaidButton, CancelUnpaidButton, PaymentReceivedButton, RefundSentButton } from "./payment-actions";

export const metadata = { title: "Order" };

const linkClass = "font-semibold text-forest underline underline-offset-4";
const card = "rounded-lg border border-line bg-paper-raised p-5";
const when = (iso: string) => `${formatDate(iso)}, ${formatTime(iso)}`;

type Detail = NonNullable<Awaited<ReturnType<typeof findOrderForAdmin>>>;

function ShopPart({ order, part }: { order: Detail["order"]; part: Detail["parts"][number] }) {
  const { sellerOrder: so, shopName, items } = part;
  const amount = formatLkr(so.subtotalCents + so.shippingCents);
  const steps = [
    so.dispatchedAt &&
      `Sent on ${formatDate(so.dispatchedAt)} with ${so.courierName ?? "a courier"}${so.trackingRef ? `, tracking ${so.trackingRef}` : ""}.`,
    so.completedAt && `Delivered on ${formatDate(so.completedAt)}.`,
    so.cancelReason && `Cancelled: ${so.cancelReason}`,
    so.payoutId && "The maker’s payout includes this order.",
  ].filter(Boolean);
  return (
    <section aria-label={shopName} className={card}>
      <h2 className="flex flex-wrap items-center gap-3 font-sans text-base font-semibold">
        <Link href={`/admin/sellers/${so.shopId}`} className="underline underline-offset-4">
          {shopName}
        </Link>
        <StatusBadge status={so.status} />
      </h2>
      <ul className="mt-3 divide-y divide-line">
        {items.map((i) => (
          <li key={i.id} className="flex flex-wrap justify-between gap-2 py-3">
            <span>
              {i.quantity} × {i.productTitle}
              {i.variantLabel ? <span className="text-ink-soft">, {i.variantLabel}</span> : null}
            </span>
            <span className="tabular-nums">{formatLkr(i.unitPriceCents * i.quantity)}</span>
            <CustomizationDetails customization={i.customization} />
          </li>
        ))}
      </ul>
      <dl className="grid grid-cols-[1fr_auto] gap-y-1 border-t border-line pt-3">
        <dt>Delivery</dt>
        <dd className="text-right tabular-nums">{so.shippingCents ? formatLkr(so.shippingCents) : "Free"}</dd>
        <dt className="font-semibold">Total</dt>
        <dd className="text-right font-semibold tabular-nums">{amount}</dd>
        <dt className="text-ink-soft">CeyLiving commission</dt>
        <dd className="text-right text-ink-soft tabular-nums">{so.commissionRateBps / 100}%</dd>
      </dl>
      {steps.map((step) => (
        <p key={String(step)} className="mt-3 text-ink-soft">
          {step}
        </p>
      ))}
      <div className="mt-4 flex flex-wrap gap-2 empty:hidden">
        {canCancelPaid(so) ? (
          <CancelPaidButton
            sellerOrderId={so.id}
            shopName={shopName}
            amount={amount}
            isSent={so.status === "DISPATCHED" || so.status === "COMPLETED"}
          />
        ) : null}
        {so.status === "CANCELLED" && order.paidAt ? (
          <RefundSentButton sellerOrderId={so.id} orderNumber={order.orderNumber} amount={amount} />
        ) : null}
      </div>
    </section>
  );
}

async function Order({ params }: { params: PageProps<"/admin/orders/[id]">["params"] }) {
  const { id } = await params;
  await requireRole(["ADMIN"], `/admin/orders/${id}`);
  const detail = await findOrderForAdmin(id);
  if (!detail) notFound();
  const { order, parts } = detail;
  const [customer, history, users] = await Promise.all([
    order.customerId ? findUserById(order.customerId) : undefined,
    auditLogOf(order.id, ...parts.map((p) => p.sellerOrder.id)),
    listUsers(),
  ]);
  const names = new Map(users.map((u) => [u.id, u.name]));
  const { shippingAddress: to } = order;
  const isWaiting = order.paymentStatus === "PENDING";
  const payment = {
    PENDING: order.expiresAt ? `Waiting for payment until ${when(order.expiresAt)}.` : "Waiting for payment.",
    PAID: "Paid.",
    EXPIRED: "Not paid. The order was cancelled.",
    REFUNDED: "Paid and refunded.",
    PARTIALLY_REFUNDED: "Paid and partly refunded.",
  }[order.paymentStatus];
  return (
    <>
      <p className="mb-3">
        <Link href="/admin/orders" className={`text-sm ${linkClass}`}>
          All orders
        </Link>
      </p>
      <PageTitle title={order.orderNumber} description={`Placed ${when(order.placedAt)}.`} />
      <div className="space-y-6">
        <section aria-labelledby="payment-h" className={card}>
          <h2 id="payment-h" className="font-sans text-base font-semibold">
            Payment
          </h2>
          <p className="mt-2">
            <span className="font-semibold tabular-nums">{formatLkr(order.totalCents)}</span>. {payment}
            {order.paidAt ? ` Confirmed ${when(order.paidAt)}.` : ""}
            {order.paymentReference ? ` Bank reference ${order.paymentReference}.` : ""}
          </p>
          {isWaiting ? (
            <div className="mt-4 flex flex-wrap gap-2">
              <PaymentReceivedButton
                orderId={order.id}
                orderNumber={order.orderNumber}
                amount={formatLkr(order.totalCents)}
              />
              <CancelUnpaidButton orderId={order.id} orderNumber={order.orderNumber} />
            </div>
          ) : null}
        </section>

        <section aria-labelledby="customer-h" className={card}>
          <h2 id="customer-h" className="font-sans text-base font-semibold">
            Customer
          </h2>
          <address className="mt-2 not-italic text-ink-soft">
            {to.recipientName}
            <br />
            {[to.line1, to.line2, to.city, to.district, to.postalCode].filter(Boolean).join(", ")}
            <br />
            {to.phone}
          </address>
          <p className="mt-2 text-sm">
            {customer ? (
              <Link href={`/admin/users/${customer.id}`} className={linkClass}>
                {customer.name}’s account
              </Link>
            ) : (
              <span className="text-ink-soft">Ordered without an account: tell them about changes on WhatsApp.</span>
            )}
          </p>
        </section>

        {parts.map((part) => (
          <ShopPart key={part.sellerOrder.id} order={order} part={part} />
        ))}
      </div>

      <h2 className="mt-10 mb-4 text-2xl">History</h2>
      {history.length ? (
        <ul className="space-y-2">
          {history.map((h) => (
            <li key={h.id} className="rounded-md border border-line bg-paper-raised px-4 py-3">
              <span className="font-semibold">{h.action}</span> by {auditActorName(h.actorId, names)},{" "}
              {formatDate(h.createdAt)}
              {h.reason ? <span className="block text-ink-soft">Reason: {h.reason}</span> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-ink-soft">No admin actions on this order.</p>
      )}
    </>
  );
}

export default function AdminOrderPage(props: PageProps<"/admin/orders/[id]">) {
  return (
    <Suspense fallback={<div className="skeleton h-96 rounded-lg" aria-busy="true" />}>
      <Order params={props.params} />
    </Suspense>
  );
}
