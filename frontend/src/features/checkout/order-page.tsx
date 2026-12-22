import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Container } from "@/components/ui/section-heading";
import { formatDate, formatLkr, formatTime } from "@/lib/format";
import { chosenOption, findPlacedOrder } from "@/services/orders";

export const metadata: Metadata = { title: "Your order", robots: { index: false } };

type Params = PageProps<"/checkout/order/[orderId]">["params"];

export default function OrderPage(props: PageProps<"/checkout/order/[orderId]">) {
  return (
    <Container className="pt-10">
      <Suspense fallback={<div className="skeleton h-96 rounded-lg" aria-busy="true" />}>
        <OrderContent params={props.params} />
      </Suspense>
    </Container>
  );
}

/** The address isn't shown: anyone who has this link can open the page. */
async function OrderContent({ params }: { params: Params }) {
  await connection();
  const placed = await findPlacedOrder((await params).orderId);
  if (!placed) notFound();
  const { order, shops, whatsappUrl } = placed;
  const steps = [
    { title: "Send us the order", text: "WhatsApp opens with your order already written. Press Send." },
    {
      title: "Pay by bank transfer",
      text: `We reply with our bank details. The total is ${formatLkr(order.totalCents)}.`,
    },
    { title: "Send your payment slip", text: "Send a photo of the slip in the same chat." },
    { title: "We check it and the maker ships", text: "We tell you on WhatsApp when your payment has arrived." },
  ];
  return (
    <div className="grid gap-10 lg:grid-cols-[1fr_380px] lg:items-start">
      <div>
        <p className="font-semibold text-forest">Order {order.orderNumber}</p>
        <h1 className="mt-2 text-[2.4rem] sm:text-[3rem]">Finish your order on WhatsApp</h1>
        <p className="mt-3 max-w-xl text-lg text-ink-soft">
          Your order is waiting for payment.
          {order.expiresAt ? ` Please pay by ${formatTime(order.expiresAt)} on ${formatDate(order.expiresAt)}.` : ""}
        </p>
        {whatsappUrl ? (
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-6 inline-flex h-12 items-center rounded-full bg-forest px-7 font-semibold text-paper transition-[background-color,transform] hover:bg-forest-deep active:scale-[0.98]"
          >
            Open WhatsApp
          </a>
        ) : null}
        <ol className="mt-10 space-y-6">
          {steps.map((s, i) => (
            <li key={s.title} className="flex gap-4">
              <span className="grid size-10 shrink-0 place-items-center rounded-full border border-forest font-display text-lg text-forest">
                {i + 1}
              </span>
              <div>
                <h2 className="font-sans text-lg font-semibold">{s.title}</h2>
                <p className="mt-0.5 text-ink-soft">{s.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
      <aside aria-labelledby="order-summary" className="rounded-lg bg-sage p-6">
        <h2 id="order-summary" className="font-display text-2xl">
          Your order
        </h2>
        <ul className="mt-5 space-y-4">
          {shops.map((shop) => (
            <li key={shop.name} className="border-b border-ink/10 pb-4 text-[0.95rem]">
              <p className="font-semibold">{shop.name}</p>
              {shop.items.map((item) => (
                <p key={item.id} className="mt-1 flex justify-between gap-3 text-ink-soft">
                  <span>
                    {item.quantity} × {item.productTitle}
                    {chosenOption(item) ? `, ${chosenOption(item)}` : ""}
                  </span>
                  <span className="shrink-0 tabular-nums">{formatLkr(item.unitPriceCents * item.quantity)}</span>
                </p>
              ))}
              <p className="mt-1 flex justify-between text-ink-soft">
                <span>Delivery</span>
                <span className="tabular-nums">{shop.shippingCents ? formatLkr(shop.shippingCents) : "Free"}</span>
              </p>
            </li>
          ))}
        </ul>
        <p className="mt-4 flex justify-between text-lg font-semibold">
          <span>Total to pay</span>
          <span className="tabular-nums">{formatLkr(order.totalCents)}</span>
        </p>
      </aside>
    </div>
  );
}
