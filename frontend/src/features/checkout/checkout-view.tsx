"use client";

import Link from "next/link";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { placeOrderAction } from "@/services/order-actions";
import { summarizeCart } from "@/lib/cart-summary";
import { PAYMENT_WINDOW_HOURS } from "@/lib/config";
import { DISTRICTS } from "@/lib/districts";
import { formatLkr } from "@/lib/format";
import { clearBuyNow, removeLines, selectBuyNow, selectCart, useStore } from "@/services/cart";
import { useCatalogueLookup } from "@/services/use-catalogue-lookup";
import { FormResult } from "@/components/forms/action-form";
import { Field } from "@/components/forms/fields";
import { PersonCheck } from "@/components/forms/person-check";
import { ShieldIcon } from "@/components/ui/icons";
import type { Address } from "@/lib/types";
import { useHydrated } from "@/lib/use-hydrated";

/** Details of a signed-in customer, to fill in the form. Empty for everyone else. */
export interface CheckoutCustomer {
  name?: string;
  phone?: string;
}

/**
 * Sends the items, the delivery address and a key made when the page opens. The server works out the prices; the
 * totals here are a preview. Then WhatsApp opens in a new tab and this one shows the order.
 */
export function CheckoutView({
  customer,
  addresses,
  buyNow,
  checkKey,
}: {
  customer: CheckoutCustomer;
  addresses: Address[];
  buyNow: boolean;
  /** For the "are you a person" check, which appears after several orders in a short time. */
  checkKey: string;
}) {
  const wholeCart = useStore(selectCart);
  const buyNowLine = useStore(selectBuyNow);
  const cart = buyNow ? (buyNowLine ? [buyNowLine] : []) : wholeCart;
  const hydrated = useHydrated();
  const lookup = useCatalogueLookup(cart.map((l) => l.productSlug));
  const { groups, subtotalCents, shippingCents, totalCents } = summarizeCart(cart, lookup.products, lookup.fees);
  const [invalid, setInvalid] = useState(false);
  const [addressId, setAddressId] = useState(addresses[0]?.id ?? "");
  const saved = addresses.find((a) => a.id === addressId);
  // One key per visit to this page: a double click or a retry after a lost answer returns the same order.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [state, dispatch, pending] = useActionState(placeOrderAction, null);
  const submitted = useRef<string[]>([]);
  const chat = useRef<Window | null>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const checkRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!state) return;
    if (state.ok && "orderId" in state && state.orderId) {
      if (buyNow) clearBuyNow();
      else removeLines(submitted.current);
      if (state.whatsappUrl) chat.current?.location.replace(state.whatsappUrl);
      else chat.current?.close();
      // A full page load: moving inside the app would keep this page and its key, and the next order would reuse it.
      window.location.replace(`/checkout/order/${state.orderId}`);
      return;
    }
    chat.current?.close();
    (!state.ok && state.fieldErrors?.turnstile ? checkRef : statusRef).current?.focus();
  }, [state, buyNow]);

  if (!hydrated || !lookup.ready) return <div className="skeleton h-96 rounded-lg" aria-busy="true" />;

  const placed = state?.ok === true;
  if (groups.length === 0 && !placed && !pending) {
    return (
      <div className="rounded-lg border border-dashed border-line px-6 py-16 text-center">
        <h2 className="text-2xl">There’s nothing to check out</h2>
        <Link
          href="/shop"
          className="mt-6 inline-flex h-12 items-center rounded-full bg-forest px-7 font-semibold text-paper"
        >
          Shop creations
        </Link>
      </div>
    );
  }

  const lines = groups.flatMap((g) => g.lines);
  const errors = state && !state.ok ? (state.fieldErrors ?? {}) : {};
  const error = (name: string) => errors[`shippingAddress.${name}`];

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    form
      .querySelectorAll<HTMLInputElement | HTMLSelectElement>("input:not([type=hidden]), select")
      .forEach((el) => el.setAttribute("aria-invalid", String(!el.checkValidity())));
    if (!form.checkValidity()) {
      setInvalid(true);
      form.querySelector<HTMLElement>(":invalid")?.focus();
      return;
    }
    setInvalid(false);
    submitted.current = lines.map((l) => l.key);
    const data = new FormData(form);
    // Only what to buy; prices and totals are worked out again on the server.
    data.set(
      "lines",
      JSON.stringify(
        lines.map((l) => ({
          productSlug: l.productSlug,
          sku: l.sku,
          quantity: l.quantity,
          customization: l.customization,
        })),
      ),
    );
    // Browsers only allow a new tab straight after a click, so it opens now and gets its address with the answer.
    // If it is blocked, the order page has an "Open WhatsApp" button.
    chat.current = window.open("", "_blank");
    if (chat.current) chat.current.opener = null;
    startTransition(() => dispatch(data));
  }

  return (
    <form method="post" onSubmit={onSubmit} noValidate className="grid gap-10 lg:grid-cols-[1fr_380px] lg:items-start">
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      <div className="space-y-10">
        {invalid ? (
          <p role="alert" className="rounded-md bg-lacquer/10 px-4 py-3 text-sm text-lacquer">
            Some details are missing or invalid. They are marked below.
          </p>
        ) : null}
        {state && !state.ok && !errors.turnstile ? (
          <p
            ref={statusRef}
            tabIndex={-1}
            role="alert"
            className="rounded-md bg-lacquer/10 px-4 py-3 text-sm text-lacquer focus:outline-none"
          >
            {state.message}
            {state.fieldErrors?.lines ? ` ${state.fieldErrors.lines}` : ""}
          </p>
        ) : null}
        <fieldset className="space-y-5">
          <legend className="mb-4 font-display text-2xl">Delivery address</legend>
          {addresses.length ? (
            <div>
              <label htmlFor="saved-address" className="mb-1.5 block text-[0.95rem] font-medium">
                Saved address
              </label>
              <select
                id="saved-address"
                value={addressId}
                onChange={(e) => setAddressId(e.target.value)}
                className="h-12 w-full rounded-md border border-line bg-paper-raised px-3 focus:border-forest focus:outline-none"
              >
                {addresses.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}: {a.line1}, {a.city}
                  </option>
                ))}
                <option value="">Another address</option>
              </select>
            </div>
          ) : null}
          {/* The key fills the fields again when another saved address is chosen. */}
          <div key={addressId} className="space-y-5">
            <div className="grid gap-5 sm:grid-cols-2">
              <Field
                label="Full name"
                name="recipientName"
                autoComplete="name"
                required
                defaultValue={saved?.recipientName ?? customer.name}
                error={error("recipientName")}
              />
              <Field
                label="Mobile number"
                name="phone"
                type="tel"
                autoComplete="tel"
                inputMode="tel"
                pattern="^(\+94|0)7\d{8}$"
                required
                defaultValue={saved?.phone ?? customer.phone}
                helper="For example 0771234567"
                error={error("phone")}
              />
            </div>
            <Field
              label="Address line 1"
              name="line1"
              autoComplete="address-line1"
              defaultValue={saved?.line1}
              required
              error={error("line1")}
            />
            <Field
              label="Address line 2"
              name="line2"
              autoComplete="address-line2"
              defaultValue={saved?.line2}
              helper="Optional"
              error={error("line2")}
            />
            <div className="grid gap-5 sm:grid-cols-3">
              <Field
                label="City"
                name="city"
                autoComplete="address-level2"
                defaultValue={saved?.city}
                required
                error={error("city")}
              />
              <div>
                <label htmlFor="district" className="mb-1.5 block text-[0.95rem] font-medium">
                  District <span className="text-lacquer">*</span>
                </label>
                <select
                  id="district"
                  name="district"
                  required
                  defaultValue={saved?.district ?? ""}
                  autoComplete="address-level1"
                  className="h-12 w-full rounded-md border border-line bg-paper-raised px-3 focus:border-forest focus:outline-none aria-[invalid=true]:border-lacquer"
                >
                  <option value="" disabled>
                    Choose
                  </option>
                  {DISTRICTS.map((d) => (
                    <option key={d}>{d}</option>
                  ))}
                </select>
              </div>
              <Field
                label="Postal code"
                name="postalCode"
                autoComplete="postal-code"
                defaultValue={saved?.postalCode}
                inputMode="numeric"
                helper="Optional"
                error={error("postalCode")}
              />
            </div>
          </div>
        </fieldset>
      </div>

      <aside aria-labelledby="checkout-summary" className="rounded-lg bg-sage p-6 lg:sticky lg:top-36">
        <h2 id="checkout-summary" className="font-display text-2xl">
          Your order
        </h2>
        <ul className="mt-5 space-y-4">
          {groups.map((g) => (
            <li key={g.shop.slug} className="border-b border-ink/10 pb-4 text-[0.95rem]">
              <p className="font-semibold">{g.shop.name}</p>
              {g.lines.map((l) => (
                <p key={l.key} className="mt-1 flex justify-between gap-3 text-ink-soft">
                  <span className="truncate">
                    {l.quantity} × {l.product.title}
                  </span>
                  <span className="shrink-0 tabular-nums">{formatLkr(l.lineTotalCents)}</span>
                </p>
              ))}
              <p className="mt-1 flex justify-between text-ink-soft">
                <span>Delivery</span>
                <span className="tabular-nums">{g.shippingCents ? formatLkr(g.shippingCents) : "Free"}</span>
              </p>
            </li>
          ))}
        </ul>
        <dl className="mt-4 space-y-2 text-[0.95rem]">
          <div className="flex justify-between">
            <dt>Items</dt>
            <dd className="tabular-nums">{formatLkr(subtotalCents)}</dd>
          </div>
          <div className="flex justify-between">
            <dt>Delivery</dt>
            <dd className="tabular-nums">{shippingCents ? formatLkr(shippingCents) : "Free"}</dd>
          </div>
          <div className="flex justify-between border-t border-ink/15 pt-3 text-lg font-semibold">
            <dt>Total to pay</dt>
            <dd className="tabular-nums">{formatLkr(totalCents)}</dd>
          </div>
        </dl>
        <div ref={checkRef} tabIndex={-1} className="mt-6 scroll-mt-40 empty:hidden focus:outline-none">
          <FormResult state={state}>
            <PersonCheck siteKey={checkKey} />
          </FormResult>
        </div>
        <button
          type="submit"
          disabled={!hydrated || pending || placed}
          aria-disabled={!hydrated || pending || placed}
          className="mt-6 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-forest font-semibold text-paper transition-[background-color,transform] hover:bg-forest-deep active:scale-[0.98] disabled:opacity-60"
        >
          {pending || placed ? (
            <span
              className="size-4 animate-spin rounded-full border-2 border-current/40 border-t-current"
              aria-hidden="true"
            />
          ) : null}
          {pending || placed ? "Placing your order…" : "Order on WhatsApp"}
        </button>
        <p className="mt-3 flex items-start gap-2 text-sm text-ink-soft">
          <ShieldIcon size={18} className="mt-0.5 shrink-0 text-forest" />
          WhatsApp opens with your order written for you. Press Send, pay by bank transfer, then send us the payment
          slip within {PAYMENT_WINDOW_HOURS} hours.
        </p>
      </aside>
    </form>
  );
}
