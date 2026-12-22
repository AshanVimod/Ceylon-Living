// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import type { CheckoutInput } from "@/lib/validation/checkout";
import { mockData } from "@/mocks/db";
import { queryCatalogue } from "./catalogue";
import { findPlacedOrder, placeOrder } from "./orders";

const address = {
  recipientName: "Test Buyer",
  line1: "1 Secret Lane",
  city: "Kandy",
  district: "Kandy",
  phone: "0771234567",
} as CheckoutInput["shippingAddress"];

const order = (lines: CheckoutInput["lines"], idempotencyKey = crypto.randomUUID()): CheckoutInput => ({
  idempotencyKey,
  lines,
  shippingAddress: address,
});

async function readyItem() {
  const { items } = await queryCatalogue({});
  const product = items.find(
    (p) => p.type === "READY_TO_SHIP" && !p.customization?.length && p.variants[0]!.stock > 0,
  )!;
  return { product, variant: product.variants[0]! };
}

beforeEach(() => {
  mockData().settings.whatsappNumber = "94000000000";
});

describe("placing an order", () => {
  it("waits for payment and opens WhatsApp without the customer's address or phone", async () => {
    const { product, variant } = await readyItem();
    const line = { productSlug: product.slug, sku: variant.sku, quantity: 1, customization: {} };
    const placed = await placeOrder(order([line]));

    expect(placed.order.paymentStatus).toBe("PENDING");
    expect(placed.order.subtotalCents).toBe(variant.priceCents);
    expect(placed.order.totalCents).toBe(placed.order.subtotalCents + placed.order.shippingCents);
    const url = new URL(placed.whatsappUrl!);
    expect(url.origin + url.pathname).toBe("https://wa.me/94000000000");
    const message = url.searchParams.get("text")!;
    expect(message).toContain(product.title);
    expect(message).toContain(placed.order.orderNumber);
    expect(message).not.toMatch(/Secret Lane|0771234567|Test Buyer/);
  });

  it("says which option was chosen, for items with several", async () => {
    const { items } = await queryCatalogue({});
    const product = items.find((p) => p.variants.length > 1 && !p.customization?.length)!;
    const variant = product.variants[1]!;
    const line = { productSlug: product.slug, sku: variant.sku, quantity: 1, customization: {} };
    const placed = await placeOrder(order([line]));
    expect(new URL(placed.whatsappUrl!).searchParams.get("text")).toContain(`${product.title} (${variant.label}) × 1`);
  });

  it("makes one order when the same request arrives twice at once", async () => {
    const { product, variant } = await readyItem();
    const input = order([{ productSlug: product.slug, sku: variant.sku, quantity: 1, customization: {} }]);
    const before = mockData().orders.length;
    const [a, b] = await Promise.all([placeOrder(input), placeOrder(input)]);
    expect(a.order.id).toBe(b.order.id);
    expect(mockData().orders).toHaveLength(before + 1);
  });

  it("refuses more than the stock, also when split over two lines", async () => {
    const { product, variant } = await readyItem();
    const line = { productSlug: product.slug, sku: variant.sku, customization: {} };
    await expect(
      placeOrder(
        order([
          { ...line, quantity: variant.stock },
          { ...line, quantity: 1 },
        ]),
      ),
    ).rejects.toThrow(/left of/);
  });

  it("refuses an item without its required personal details", async () => {
    const { items } = await queryCatalogue({ customizable: true });
    const product = items.find((p) => p.customization?.some((f) => f.isRequired))!;
    const line = { productSlug: product.slug, sku: product.variants[0]!.sku, quantity: 1, customization: {} };
    await expect(placeOrder(order([line]))).rejects.toThrow(/Check/);
  });

  it("refuses an unknown item, and any order while no WhatsApp number is set", async () => {
    await expect(
      placeOrder(order([{ productSlug: "no-such-item", sku: "x", quantity: 1, customization: {} }])),
    ).rejects.toThrow(/no longer for sale/);
    mockData().settings.whatsappNumber = "";
    const { product, variant } = await readyItem();
    await expect(
      placeOrder(order([{ productSlug: product.slug, sku: variant.sku, quantity: 1, customization: {} }])),
    ).rejects.toThrow(/can’t take orders/);
  });

  it("finds an order by its private id only, not by its number", async () => {
    const { order: existing } = (await findPlacedOrder(mockData().orders[0]!.id))!;
    expect(await findPlacedOrder(existing.orderNumber)).toBeUndefined();
  });
});
