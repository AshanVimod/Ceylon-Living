import { describe, expect, it } from "vitest";
import { itemId, shopId } from "../../prisma/sample/marketplace";
import { deliverEmails, newBrowser, PERSON, useTestDatabase } from "../../test/helpers";
import { database } from "../database/client";
import { MS, ORDERS_BEFORE_CHECK, USE_LIMITS } from "../rules";
import { runAutomaticTasks } from "./automatic";
import {
  cancelUnpaidOrder,
  confirmDelivery,
  confirmPayment,
  customerOrder,
  findPlacedOrder,
  generatePayouts,
  limitOrders,
  listPayouts,
  markPayoutPaid,
  moveOrder,
  ordersOfShop,
  paymentsOverview,
  payoutBankDetails,
  placeOrder,
  recordRefund,
  setWhatsAppNumber,
} from "./index";
import { shopsToPay } from "./payouts";

useTestDatabase({ marketplace: true });

const ADMIN = "user_admin";
const BUYER = "user_customer";
const SELLER = "user_seller";
const MASKS = shopId("ambalangoda-mask-house");
const NAGA = { productSlug: "naga-raksha-mask", sku: "NRM-L" }; // 3 in stock, LKR 18,500
const GURULU = { productSlug: "gurulu-raksha-mask", sku: "GRM-1" }; // 2 in stock

const address = {
  recipientName: "Test Buyer",
  line1: "1 Secret Lane",
  city: "Kandy",
  district: "Kandy",
  phone: "0771234567",
};
const line = (item: { productSlug: string; sku: string }, quantity = 1, customization = {}) => ({
  ...item,
  quantity,
  customization,
});
const checkout = (...lines: ReturnType<typeof line>[]) => ({
  idempotencyKey: crypto.randomUUID(),
  lines: lines.length ? lines : [line(NAGA)],
  shippingAddress: address,
});
const stockOf = async ({ productSlug, sku }: typeof NAGA) =>
  (
    await database().productVariant.findUniqueOrThrow({
      where: { productId_sku: { productId: itemId(productSlug), sku } },
    })
  ).stock;
const orderRow = (id: string) => database().order.findUniqueOrThrow({ where: { id }, include: { sellerOrders: true } });
const partOf = async (id: string) => (await orderRow(id)).sellerOrders[0]!;
const later = (days: number) => new Date(Date.now() + days * MS.day);

async function paidOrder(reference: string, customerId = BUYER) {
  const id = await placeOrder(checkout(), customerId);
  await confirmPayment(ADMIN, id, reference);
  return { id, part: await partOf(id) };
}

describe("placing an order", () => {
  it("takes prices from the database, one delivery fee per shop, and the items out of stock", async () => {
    const id = await placeOrder(checkout(line(GURULU), line({ productSlug: "macrame-plant-hanger", sku: "MPH-1" })));
    const { order, shops } = (await findPlacedOrder(id))!;
    expect(order).toMatchObject({ paymentStatus: "PENDING", customerId: undefined });
    expect(order.orderNumber).toMatch(/^CM-\d{4}-\d{6}$/);
    expect(shops).toHaveLength(2);
    const items = shops.flatMap((s) => s.items);
    expect(order.subtotalCents).toBe(items.reduce((sum, i) => sum + i.unitPriceCents, 0));
    expect(order.totalCents).toBe(order.subtotalCents + shops.reduce((sum, s) => sum + s.shippingCents, 0));
    expect(await stockOf(GURULU)).toBe(1);
  });

  it("makes one order when the same request arrives many times at once", async () => {
    const input = checkout();
    const ids = await Promise.all([1, 2, 3, 4].map(() => placeOrder(input)));
    expect(new Set(ids).size).toBe(1);
    expect(await stockOf(NAGA)).toBe(2);
  });

  it("sells the last one once, however many people buy at the same moment", async () => {
    const results = await Promise.allSettled([1, 2, 3, 4, 5].map(() => placeOrder(checkout(line(GURULU)))));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    expect(await stockOf(GURULU)).toBe(0);
    await expect(placeOrder(checkout(line(GURULU)))).rejects.toThrow("sold out");
  });

  it("refuses more than the stock, also over two lines, and then takes nothing", async () => {
    await expect(placeOrder(checkout(line(GURULU), line(NAGA, 2), line(NAGA, 2)))).rejects.toThrow("Only 3 left of");
    expect([await stockOf(GURULU), await stockOf(NAGA)]).toEqual([2, 3]);
  });

  it("refuses unknown items, items of a suspended shop and missing personal details", async () => {
    const gone = /no longer for sale/;
    await expect(placeOrder(checkout(line({ productSlug: "nothing", sku: "x" })))).rejects.toThrow(gone);
    await expect(placeOrder(checkout(line({ ...NAGA, sku: "GRM-1" })))).rejects.toThrow(gone);
    const hidden = await database().product.findFirstOrThrow({
      where: { shop: { status: "SUSPENDED" } },
      include: { variants: true },
    });
    const suspended = { productSlug: hidden.slug, sku: hidden.variants[0]!.sku };
    await expect(placeOrder(checkout(line(suspended)))).rejects.toThrow(gone);

    const field = await database().customizationField.findFirstOrThrow({
      where: { isRequired: true, product: { shop: { status: "ACTIVE" } } },
      include: { product: { include: { variants: true } } },
    });
    const personal = { productSlug: field.product.slug, sku: field.product.variants[0]!.sku };
    await expect(placeOrder(checkout(line(personal)))).rejects.toThrow(/Check “/);
  });

  it("stops while no WhatsApp number is set, and for a visitor who orders without end", async () => {
    await setWhatsAppNumber(ADMIN, "");
    await expect(placeOrder(checkout())).rejects.toThrow("can’t take orders");
    const visitor = await newBrowser().headers();
    for (let i = 0; i < ORDERS_BEFORE_CHECK; i++) await limitOrders(visitor, undefined);
    // From here on the visitor has to pass the "are you a person" check.
    await expect(limitOrders(visitor, undefined)).rejects.toThrow("you’re a person");
    for (let i = ORDERS_BEFORE_CHECK + 1; i < USE_LIMITS.order.max; i++) await limitOrders(visitor, PERSON);
    await expect(limitOrders(visitor, PERSON)).rejects.toThrow("many times");
    await limitOrders(await newBrowser("203.0.113.99").headers(), undefined);
  });

  it("is found by its private id only, not by its number", async () => {
    const { order } = (await findPlacedOrder(await placeOrder(checkout())))!;
    expect(await findPlacedOrder(order.orderNumber)).toBeUndefined();
    expect(await customerOrder("user_applicant", order.orderNumber)).toBeUndefined();
  });
});

describe("checking payments by hand", () => {
  it("sends a paid order to the maker, who couldn't see it before, and emails both", async () => {
    const id = await placeOrder(checkout(), BUYER);
    const shopSees = async () => (await ordersOfShop(MASKS)).find((o) => o.order.id === id);
    expect(await shopSees()).toBeUndefined();
    const { id: part } = await partOf(id);
    await expect(moveOrder(SELLER, { sellerOrderId: part, to: "ACCEPTED" })).rejects.toThrow("not found");

    await confirmPayment(ADMIN, id, "trf 1001");
    expect(await orderRow(id)).toMatchObject({ paymentStatus: "PAID", paymentReference: "TRF 1001" });
    expect(await shopSees()).toMatchObject({ sellerOrder: { status: "NEW" }, buyer: address });
    expect((await deliverEmails()).map((e) => e.to).sort()).toEqual(["anushka@example.lk", "ruwan@example.lk"]);
    const log = await database().auditEntry.findFirstOrThrow({ where: { targetId: id } });
    expect(log).toMatchObject({ actorId: ADMIN, action: "order.paid" });
  });

  it("refuses a bank reference that was used before, and a second confirmation", async () => {
    const first = await paidOrder("TRF-7");
    const second = await placeOrder(checkout());
    await expect(confirmPayment(ADMIN, second, "trf-7")).rejects.toMatchObject({
      fieldErrors: { reference: expect.stringContaining("Already used for order CM-") },
    });
    expect((await orderRow(second)).paymentStatus).toBe("PENDING");
    await expect(confirmPayment(ADMIN, first.id, "TRF-8")).rejects.toThrow("isn’t waiting");
  });

  it("ends in one result when a payment is confirmed and cancelled at the same moment", async () => {
    const id = await placeOrder(checkout());
    const both = [confirmPayment(ADMIN, id, "TRF-9"), cancelUnpaidOrder(ADMIN, id, "Not paid")];
    expect((await Promise.allSettled(both)).filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const { paymentStatus } = await orderRow(id);
    expect(await stockOf(NAGA)).toBe(paymentStatus === "PAID" ? 2 : 3);
  });

  it("puts the items of a cancelled unpaid order back in stock, once", async () => {
    const id = await placeOrder(checkout(line(NAGA, 2)), BUYER);
    await cancelUnpaidOrder(ADMIN, id, "The customer changed their mind");
    await expect(cancelUnpaidOrder(ADMIN, id, "Again")).rejects.toThrow("isn’t waiting");
    expect(await stockOf(NAGA)).toBe(3);
  });

  it("asks for a refund only when a paid order is cancelled, and records it once", async () => {
    const { id, part } = await paidOrder("TRF-10");
    await expect(recordRefund(ADMIN, part.id, "OUT-1")).rejects.toThrow("nothing to refund");
    await moveOrder(SELLER, { sellerOrderId: part.id, to: "CANCELLED", reason: "The wood split" });
    expect((await paymentsOverview()).toRefund.map((r) => r.order.id)).toEqual([id]);
    const both = [recordRefund(ADMIN, part.id, "OUT-1"), recordRefund(ADMIN, part.id, "OUT-1")];
    expect((await Promise.allSettled(both)).filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await orderRow(id)).paymentStatus).toBe("REFUNDED");
  });
});

describe("from paid to delivered", () => {
  it("is moved only by the shop that got the order, and confirmed only by its customer", async () => {
    const { part } = await paidOrder("TRF-20");
    const accept = { sellerOrderId: part.id, to: "ACCEPTED" as const };
    await expect(moveOrder("user_seller_suspended", accept)).rejects.toThrow("not found");
    await expect(moveOrder(BUYER, accept)).rejects.toThrow("don’t have a shop");
    await moveOrder(SELLER, accept);
    await expect(moveOrder(SELLER, accept)).rejects.toThrow("can’t move");
    await moveOrder(SELLER, { sellerOrderId: part.id, to: "DISPATCHED", courierName: "Demo", trackingRef: "T-1" });
    await expect(confirmDelivery("user_applicant", part.id)).rejects.toThrow("not found");
    await confirmDelivery(BUYER, part.id);
    expect((await database().sellerOrder.findUniqueOrThrow({ where: { id: part.id } })).status).toBe("COMPLETED");
  });

  it("hides the buyer's address from the seller some weeks after delivery", async () => {
    const { count } = await database().sellerOrder.updateMany({
      where: { shopId: MASKS, status: "COMPLETED" },
      data: { completedAt: later(-31) },
    });
    expect(count).toBeGreaterThan(0);
    const old = (await ordersOfShop(MASKS)).filter((o) => o.sellerOrder.status === "COMPLETED");
    for (const o of old)
      expect([o.buyer, JSON.stringify(o)]).toEqual([undefined, expect.not.stringContaining("Temple")]);
  });

  it("is paid out once, also when two admins press the button together", async () => {
    await Promise.all([generatePayouts(ADMIN), generatePayouts(ADMIN)]);
    const payouts = await listPayouts();
    const orders = payouts.flatMap((p) => p.sellerOrderIds);
    expect(new Set(orders).size).toBe(orders.length);
    expect(new Set(payouts.map((p) => p.shopId)).size).toBe(payouts.length);
    const { id, grossCents, commissionCents, netCents } = payouts[0]!;
    expect(netCents).toBe(grossCents - commissionCents);
    // The admin sees where to send it, and each look is written down without the number.
    expect(await payoutBankDetails(ADMIN, id)).toMatchObject({ bankName: "Demo Bank", accountNumber: "000000004821" });
    const looks = await database().auditEntry.findMany({ where: { action: "payout.account_viewed" } });
    expect(looks).toMatchObject([{ actorId: ADMIN, targetId: id }]);
    expect(JSON.stringify(looks)).not.toContain("4821");
    // Every one of these shops waits for its bank transfer, until the payout is marked paid.
    const waiting = await shopsToPay();
    expect(waiting).toBe(payouts.filter((p) => p.status === "SCHEDULED").length);
    await markPayoutPaid(ADMIN, id, "OUT-9");
    expect(await shopsToPay()).toBe(waiting - 1);
    await expect(payoutBankDetails(ADMIN, id)).rejects.toThrow("already paid");
    await expect(markPayoutPaid(ADMIN, id, "OUT-9")).rejects.toThrow("Only scheduled");
  });
});

describe("what the site does by itself", () => {
  it("cancels an unpaid order a day after its time to pay, and not before", async () => {
    const id = await placeOrder(checkout(line(NAGA, 2)), BUYER);
    expect((await runAutomaticTasks(later(1.5))).unpaid).toBe(0);
    expect((await paymentsOverview()).waiting.map((w) => w.order.id)).toContain(id);
    expect((await runAutomaticTasks(later(2.1))).unpaid).toBe(1);
    expect(await orderRow(id)).toMatchObject({ paymentStatus: "EXPIRED", sellerOrders: [{ status: "CANCELLED" }] });
    expect(await stockOf(NAGA)).toBe(3);
    expect((await runAutomaticTasks(later(3))).unpaid).toBe(0);
    const log = await database().auditEntry.findFirstOrThrow({ where: { targetId: id } });
    expect(log).toMatchObject({ actorId: null, reason: "Not paid within 24 hours." });
  });

  it("cancels a paid order nobody accepted, and asks an admin to send the money back", async () => {
    const { id } = await paidOrder("TRF-30");
    expect((await runAutomaticTasks(later(2.9))).unaccepted).toBe(0);
    expect((await runAutomaticTasks(later(3.1))).unaccepted).toBe(1);
    expect((await paymentsOverview()).toRefund.map((r) => r.order.id)).toEqual([id]);
    const told = await database().notification.count({ where: { userId: ADMIN, type: "order.refund_needed" } });
    expect(told).toBe(1);
  });

  it("completes orders that were sent a week ago", async () => {
    expect((await runAutomaticTasks(later(2))).completed).toBe(0); // the sample order was sent 4 days ago
    const both = await Promise.all([runAutomaticTasks(later(3.1)), runAutomaticTasks(later(3.1))]);
    expect(both.reduce((sum, r) => sum + r.completed, 0)).toBe(1);
  });
});
