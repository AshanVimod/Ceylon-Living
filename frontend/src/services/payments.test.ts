// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockData } from "@/mocks/db";
import { buildSeed } from "@/mocks/seed";
import { people, resetPeople } from "../../test/fake-accounts";
import { placeOrder, ordersOfShop } from "./orders";
import { queryCatalogue } from "./catalogue";
import { cancelUnpaidAction, paymentReceivedAction, refundSentAction } from "./payment-actions";
import { transitionOrderAction } from "./order-actions";
import { saveWhatsAppNumberAction } from "./settings-actions";

let viewer: string | null = null;
vi.mock("./session", () => ({
  currentUser: async () => people.get(viewer ?? "") ?? null,
}));
vi.mock("@ceyliving/backend/accounts", () => import("../../test/fake-accounts"));

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
};

async function newOrder() {
  const { items } = await queryCatalogue({});
  const product = items.find(
    (p) =>
      p.shopSlug === "ambalangoda-mask-house" &&
      !p.customization?.length &&
      (p.type === "MADE_TO_ORDER" || p.variants[0]!.stock > 0),
  )!;
  const { order } = await placeOrder({
    idempotencyKey: crypto.randomUUID(),
    lines: [{ productSlug: product.slug, sku: product.variants[0]!.sku, quantity: 1, customization: {} }],
    shippingAddress: {
      recipientName: "Test",
      line1: "1 Lane",
      line2: undefined,
      city: "Kandy",
      district: "Kandy",
      postalCode: undefined,
      phone: "0771234567",
    },
  });
  return { order, part: mockData().sellerOrders.find((so) => so.orderId === order.id)! };
}

beforeEach(() => {
  Object.assign(mockData(), buildSeed(new Date()));
  resetPeople();
  viewer = "user_admin";
});

describe("checking payments by hand", () => {
  it("sends a paid order to the maker, who couldn't see it before", async () => {
    const { order, part } = await newOrder();
    const shopSees = async () => (await ordersOfShop(part.shopId)).some((o) => o.order.id === order.id);
    expect(await shopSees()).toBe(false);

    const result = await paymentReceivedAction(null, form({ orderId: order.id, reference: "TRF 1001" }));
    expect(result.ok).toBe(true);
    expect(order).toMatchObject({ paymentStatus: "PAID", paymentReference: "TRF 1001" });
    expect(part.status).toBe("NEW");
    expect(await shopSees()).toBe(true);
    expect(mockData().auditLog.at(-1)).toMatchObject({
      actorId: "user_admin",
      action: "order.paid",
      targetId: order.id,
    });
  });

  it("refuses a bank reference that was used before, and a second confirmation", async () => {
    const [first, second] = [await newOrder(), await newOrder()];
    await paymentReceivedAction(null, form({ orderId: first.order.id, reference: "TRF-7" }));
    const reused = await paymentReceivedAction(null, form({ orderId: second.order.id, reference: "trf-7" }));
    expect(reused.ok).toBe(false);
    expect(second.order.paymentStatus).toBe("PENDING");
    expect((await paymentReceivedAction(null, form({ orderId: first.order.id, reference: "TRF-8" }))).ok).toBe(false);
  });

  it.each(["user_customer", "user_seller", null])(
    "doesn't let %s confirm, cancel or change the number",
    async (who) => {
      const { order } = await newOrder();
      const before = mockData().settings.whatsappNumber;
      viewer = who;
      const results = [
        await paymentReceivedAction(null, form({ orderId: order.id, reference: "TRF-9" })),
        await cancelUnpaidAction(null, form({ orderId: order.id, reason: "Not allowed to do this" })),
        await saveWhatsAppNumberAction(null, form({ whatsappNumber: "0771234567" })),
      ];
      expect(results.map((r) => r.ok)).toEqual([false, false, false]);
      expect(order.paymentStatus).toBe("PENDING");
      expect(mockData().settings.whatsappNumber).toBe(before);
    },
  );

  it("asks for a refund only when a paid order is cancelled", async () => {
    const { order, part } = await newOrder();
    await paymentReceivedAction(null, form({ orderId: order.id, reference: "TRF-10" }));
    const refund = () => refundSentAction(null, form({ sellerOrderId: part.id, reference: "OUT-10" }));
    expect((await refund()).ok).toBe(false);
    viewer = "user_seller";
    const cancel = form({ sellerOrderId: part.id, to: "CANCELLED", reason: "The wood split while carving" });
    expect((await transitionOrderAction(null, cancel)).ok).toBe(true);
    viewer = "user_admin";
    expect((await refund()).ok).toBe(true);
    expect(order.paymentStatus).toBe("REFUNDED");
    expect((await refund()).ok).toBe(false);
  });
});

describe("a seller's orders", () => {
  it("can't be changed by another seller", async () => {
    const { order, part } = await newOrder();
    await paymentReceivedAction(null, form({ orderId: order.id, reference: "TRF-11" }));
    viewer = "user_seller_suspended";
    expect((await transitionOrderAction(null, form({ sellerOrderId: part.id, to: "ACCEPTED" }))).ok).toBe(false);
    expect(part.status).toBe("NEW");
  });
});
