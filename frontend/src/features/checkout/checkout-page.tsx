import type { Metadata } from "next";
import { Suspense } from "react";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Container } from "@/components/ui/section-heading";
import { addressesOf, personCheckKey } from "@/services/accounts";
import { currentUser } from "@/services/session";
import { getWhatsAppNumber } from "@/services/settings";
import { CheckoutView } from "./checkout-view";

export const metadata: Metadata = { title: "Checkout", robots: { index: false } };

/** `?buy=now` orders only the item chosen with "Buy now"; otherwise the whole cart is ordered. */
async function CheckoutSlot({ searchParams }: { searchParams: PageProps<"/checkout">["searchParams"] }) {
  const [{ buy }, user, number] = await Promise.all([searchParams, currentUser(), getWhatsAppNumber()]);
  if (!number) {
    return (
      <p role="alert" className="rounded-md bg-turmeric-soft px-4 py-3">
        We can’t take orders right now. Your cart is saved on this device, so please try again later.
      </p>
    );
  }
  return (
    <CheckoutView
      customer={{ name: user?.name, phone: user?.phone }}
      addresses={user ? await addressesOf(user.id) : []}
      buyNow={buy === "now"}
      checkKey={await personCheckKey()}
    />
  );
}

export default function CheckoutPage(props: PageProps<"/checkout">) {
  return (
    <Container className="pt-6">
      <Breadcrumbs items={[{ href: "/cart", label: "Cart" }, { label: "Checkout" }]} />
      <h1 className="mt-4 mb-8 text-[2.4rem] sm:text-[3rem]">Checkout</h1>
      <Suspense fallback={<div className="skeleton h-96 rounded-lg" aria-busy="true" />}>
        <CheckoutSlot searchParams={props.searchParams} />
      </Suspense>
    </Container>
  );
}
