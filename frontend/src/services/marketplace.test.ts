// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockData, mockPhotos } from "@/mocks/db";
import type { UploadPurpose } from "@/lib/types";
import { buildSeed } from "@/mocks/seed";
import { people, resetPeople } from "../../test/fake-accounts";
import { decideApplicationAction, submitApplicationAction } from "./application-actions";
import { getPublicProduct, getPublicShop } from "./catalogue";
import { confirmDeliveryAction, transitionOrderAction } from "./order-actions";
import { ordersOfShop, placeOrder } from "./orders";
import { paymentReceivedAction } from "./payment-actions";
import {
  archiveProductAction,
  decideProductAction,
  decideShopAction,
  savePayoutAction,
  saveProductAction,
  updateShopAction,
} from "./shop-actions";

// The promise of the marketplace, from start to finish: people apply, an admin decides, and only then can they sell.

let viewer: string | null = null;
vi.mock("./session", () => ({
  currentUser: async () => people.get(viewer ?? "") ?? null,
}));
vi.mock("@ceyliving/backend/accounts", () => import("../../test/fake-accounts"));
vi.mock("next/navigation", async (original) => ({ ...(await original()), redirect: vi.fn() }));

const APPLICANT = "user_customer";
const reason = "A clear reason for the record";
const story = "I have carved wood by hand with my family in our village workshop for many years.";

const form = (values: Record<string, string | string[]>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) for (const v of [value].flat()) data.append(name, v);
  return data;
};
const photo = (ownerId: string, purpose: UploadPurpose) => {
  const id = `upl_${crypto.randomUUID()}`;
  mockPhotos().set(id, { ownerId, purpose, bytes: new Uint8Array([1]) });
  return id;
};
const myShop = () => mockData().shops.find((s) => s.ownerId === APPLICANT);
const roleOf = (id: string) => people.get(id)?.role;

async function apply() {
  viewer = APPLICANT;
  await submitApplicationAction(
    null,
    form({
      applicantName: "Test Maker",
      phone: "0771234567",
      businessType: "INDIVIDUAL",
      shopName: "Test Maker Studio",
      craft: "Hand-carved wood",
      categorySlugs: ["wood-carvings"],
      "address.line1": "1 Lane",
      "address.city": "Kandy",
      "address.district": "Kandy",
      story,
      workPhotoIds: [1, 2, 3].map(() => photo(APPLICANT, "APPLICATION_PHOTO")),
      acceptTerms: "on",
    }),
  );
  return mockData().applications.find((a) => a.userId === APPLICANT && a.shopName === "Test Maker Studio")!;
}

function saveItem() {
  const payload = {
    title: "Test carved bowl",
    categorySlug: "wood-carvings",
    description: "A small bowl, carved by hand from local wood and finished with natural oil.",
    type: "READY_TO_SHIP",
    images: [{ id: photo(APPLICANT, "PRODUCT_IMAGE"), alt: "A carved wooden bowl" }],
    variants: [{ label: "Standard", price: "2500", stock: 3 }],
  };
  return saveProductAction(null, form({ intent: "submit", payload: JSON.stringify(payload) }));
}

async function setUpShop() {
  const shop = myShop()!;
  const saved = await updateShopAction(
    null,
    form({
      name: shop.name,
      slug: shop.slug,
      craft: shop.craft,
      district: "Kandy",
      story,
      dispatchDays: "2 to 4 days",
      returnPolicy: "Returns within 7 days.",
      "logo.id": photo(APPLICANT, "SHOP_LOGO"),
      "logo.alt": "The shop logo",
      "banner.id": photo(APPLICANT, "SHOP_BANNER"),
      "banner.alt": "The workshop",
    }),
  );
  const account = { accountName: "Test Maker", bankName: "Demo Bank", branch: "Kandy", accountNumber: "12345678" };
  return [saved, await savePayoutAction(null, form(account))];
}

beforeEach(() => {
  Object.assign(mockData(), buildSeed(new Date()));
  resetPeople();
  viewer = null;
});

describe("opening a shop", () => {
  it("needs an application, and nothing can be sold while it waits", async () => {
    viewer = APPLICANT;
    expect(await saveItem()).toMatchObject({ ok: false, message: "You don’t have a shop yet." });
    const application = await apply();
    expect(application.status).toBe("PENDING");
    expect([roleOf(APPLICANT), myShop()]).toEqual(["CUSTOMER", undefined]);
    expect((await saveItem()).ok).toBe(false);
  });

  it("can't be approved by the applicant, another seller or a visitor", async () => {
    const application = await apply();
    for (viewer of [APPLICANT, "user_seller", null]) {
      const result = await decideApplicationAction(null, form({ applicationId: application.id, decision: "approve" }));
      expect(result.ok).toBe(false);
    }
    expect([application.status, roleOf(APPLICANT)]).toEqual(["PENDING", "CUSTOMER"]);
  });

  it("gives no shop to a rejected applicant", async () => {
    const application = await apply();
    viewer = "user_admin";
    await decideApplicationAction(null, form({ applicationId: application.id, decision: "reject", reason }));
    expect([application.status, roleOf(APPLICANT), myShop()]).toEqual(["REJECTED", "CUSTOMER", undefined]);
  });
});

describe("selling after approval", () => {
  it("goes from approved application to delivered order", async () => {
    const application = await apply();
    viewer = "user_admin";
    await decideApplicationAction(null, form({ applicationId: application.id, decision: "approve" }));
    expect([roleOf(APPLICANT), myShop()?.status]).toEqual(["SELLER", "DRAFT"]);

    viewer = APPLICANT;
    for (const result of await setUpShop()) expect(result).toMatchObject({ ok: true });
    expect(await saveItem()).toMatchObject({ ok: true });
    const shop = myShop()!;
    const item = mockData().products.find((p) => p.shopSlug === shop.slug)!;
    expect(item.status).toBe("PENDING_REVIEW");
    expect(await getPublicProduct(item.slug)).toBeUndefined();

    viewer = "user_admin";
    await decideProductAction(null, form({ productId: item.id, decision: "approve" }));
    expect(await getPublicProduct(item.slug)).toBeDefined();

    const buyer = "user_applicant";
    const { order } = await placeOrder(
      {
        idempotencyKey: crypto.randomUUID(),
        lines: [{ productSlug: item.slug, sku: item.variants[0]!.sku, quantity: 1, customization: {} }],
        shippingAddress: {
          recipientName: "Test",
          line1: "1 Lane",
          line2: undefined,
          city: "Galle",
          district: "Galle",
          postalCode: undefined,
          phone: "0771234567",
        },
      },
      buyer,
    );
    expect(await ordersOfShop(shop.id)).toHaveLength(0);
    await paymentReceivedAction(null, form({ orderId: order.id, reference: "TRF 2001" }));

    const part = mockData().sellerOrders.find((so) => so.orderId === order.id)!;
    const move = (to: string, extra = {}) =>
      transitionOrderAction(null, form({ sellerOrderId: part.id, to, ...extra }));
    viewer = "user_seller";
    expect((await move("ACCEPTED")).ok).toBe(false); // another shop's order
    viewer = APPLICANT;
    expect((await move("ACCEPTED")).ok).toBe(true);
    expect((await move("DISPATCHED", { courierName: "Demo Courier", trackingRef: "T-1" })).ok).toBe(true);
    viewer = buyer;
    expect((await confirmDeliveryAction(null, form({ sellerOrderId: part.id }))).ok).toBe(true);
    expect(part.status).toBe("COMPLETED");
  });

  it("stops when an admin suspends the shop or removes an item", async () => {
    const shop = mockData().shops.find((s) => s.ownerId === "user_seller")!;
    const [first, second] = mockData().products.filter((p) => p.shopSlug === shop.slug && p.status === "ACTIVE");
    viewer = "user_admin";
    await decideProductAction(null, form({ productId: first!.id, decision: "remove", reason }));
    expect(await getPublicProduct(first!.slug)).toBeUndefined();
    await decideShopAction(null, form({ shopId: shop.id, decision: "suspend", reason }));
    expect(await getPublicShop(shop.slug)).toBeUndefined();
    expect(await getPublicProduct(second!.slug)).toBeUndefined();
    expect(
      mockData()
        .auditLog.slice(-2)
        .map((e) => e.action),
    ).toEqual(["product.remove", "shop.suspend"]);
  });

  it("doesn't let a seller change another shop's item", async () => {
    const shop = mockData().shops.find((s) => s.ownerId === "user_seller")!;
    const other = mockData().products.find((p) => p.shopSlug !== shop.slug && p.status === "ACTIVE")!;
    viewer = "user_seller";
    expect((await archiveProductAction(null, form({ productId: other.id }))).ok).toBe(false);
    expect(other.status).toBe("ACTIVE");
  });
});
