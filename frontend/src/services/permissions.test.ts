// @vitest-environment node
import { limitUse } from "@ceyliving/backend/limits";
import * as marketplace from "@ceyliving/backend/marketplace";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionResult, ActionState } from "@/lib/action-result";
import { proxy } from "@/proxy";
import { decideApplicationAction, submitApplicationAction } from "./application-actions";
import { askQuestionAction, createReviewAction } from "./community-actions";
import {
  changeRoleAction,
  moderateAction,
  officialReplyAction,
  resolveReportAction,
  restrictUserAction,
} from "./moderation-actions";
import { transitionOrderAction } from "./order-actions";
import { deleteCategoryAction, saveCategoryAction } from "./category-actions";
import { cancelPaidAction, cancelUnpaidAction, paymentReceivedAction, refundSentAction } from "./payment-actions";
import { generatePayoutsAction, markPayoutPaidAction, showBankDetailsAction } from "./payout-actions";
import { uploadPhotoAction } from "./photo-actions";
import { photoResponse } from "./photos";
import { saveFeesAction, saveWhatsAppNumberAction } from "./settings-actions";
import { changePasswordAction } from "./security-actions";
import type { SessionUser } from "./session";
import { archiveProductAction, decideProductAction, decideShopAction, editProductAction } from "./shop-actions";

// Who may do what. The backend is replaced by functions that only remember their calls: a refused action must never
// reach it. What the backend then does is tested in backend/src/marketplace.

vi.mock("@ceyliving/backend/marketplace", async (original) =>
  Object.fromEntries(Object.keys(await original<object>()).map((name) => [name, vi.fn(async () => undefined)])),
);
vi.mock("@ceyliving/backend/limits", () => ({ limitUse: vi.fn() }));
let viewer: SessionUser | null = null;
vi.mock("./session", () => ({ currentUser: async () => viewer }));

const person = (role: SessionUser["role"], more: Partial<SessionUser> = {}): SessionUser => ({
  id: `user_${role}`,
  name: "Someone",
  email: "someone@example.lk",
  role,
  emailVerified: true,
  postingRestriction: "NONE",
  createdAt: "2026-01-01T00:00:00.000Z",
  ...more,
});
const backendCalls = () =>
  Object.values(marketplace).reduce((sum, f) => sum + (vi.isMockFunction(f) ? f.mock.calls.length : 0), 0);

type Action = (state: ActionState, form: FormData) => Promise<ActionResult>;
const run = (action: Action, values: Record<string, string | File>) => {
  const form = new FormData();
  for (const [name, value] of Object.entries(values)) form.set(name, value);
  return action(null, form);
};
const reason = "A clear reason for the record";
const fees = { commissionRateBps: "12.5", shippingFeeCents: "450", freeShippingFromCents: "15000" };
const category = {
  slug: "home-decor",
  name: "Candles & Soap",
  group: "MODERN",
  blurb: "Hand-poured candles and natural soap.",
  subcategories: "Candles, Soap",
  "photo.id": "1541961017774-22349e4a1262",
  "photo.alt": "A row of candles",
};
const itemEdit = {
  productId: "p",
  version: "2026-01-01T00:00:00.000Z",
  reason,
  payload: JSON.stringify({
    title: "Carved bowl",
    categorySlug: "wood-carvings",
    description: "A small bowl, carved by hand from local wood and finished with natural oil.",
    type: "READY_TO_SHIP",
    images: [{ id: "1541961017774-22349e4a1262", alt: "A carved bowl" }],
    variants: [{ label: "Standard", price: "2500", stock: "3" }],
  }),
};

beforeEach(() => {
  viewer = null;
  vi.clearAllMocks();
  vi.mocked(marketplace.decideApplication).mockResolvedValue("APPROVED");
});

describe("only admins", () => {
  it.each<[string, Action, Record<string, string>]>([
    ["decide applications", decideApplicationAction, { applicationId: "a", decision: "approve" }],
    ["decide items", decideProductAction, { productId: "p", decision: "remove", reason }],
    ["suspend shops", decideShopAction, { shopId: "s", decision: "suspend", reason }],
    ["confirm payments", paymentReceivedAction, { orderId: "o", reference: "TRF-1" }],
    ["cancel unpaid orders", cancelUnpaidAction, { orderId: "o", reason }],
    ["cancel paid orders", cancelPaidAction, { sellerOrderId: "o", reason }],
    ["record refunds", refundSentAction, { sellerOrderId: "o", reference: "TRF-1" }],
    ["make payouts", generatePayoutsAction, {}],
    ["mark payouts paid", markPayoutPaidAction, { payoutId: "p", reference: "TRF-1" }],
    ["see a seller's account number", showBankDetailsAction, { payoutId: "p" }],
    ["change the WhatsApp number", saveWhatsAppNumberAction, { whatsappNumber: "0771234567" }],
    ["change the fees", saveFeesAction, fees],
    ["save categories", saveCategoryAction, category],
    ["delete categories", deleteCategoryAction, { slug: "wood-carvings", moveTo: "home-decor" }],
    ["correct items", editProductAction, itemEdit],
    ["moderate posts", moderateAction, { targetType: "REVIEW", targetId: "r", action: "hide", reason }],
    ["reply as the team", officialReplyAction, { targetType: "REVIEW", targetId: "r", body: "Thank you" }],
    ["close reports", resolveReportAction, { reportId: "r", status: "DISMISSED", reason }],
    ["restrict people", restrictUserAction, { userId: "u", action: "ban", reason }],
    ["make admins", changeRoleAction, { userId: "u", role: "ADMIN", reason }],
    ["take admin access away", changeRoleAction, { userId: "u", role: "CUSTOMER", reason }],
  ])("%s", async (_, action, values) => {
    for (viewer of [null, person("CUSTOMER"), person("SELLER"), person("ADMIN", { needsTwoStep: true })])
      expect(await run(action, values)).toMatchObject({ ok: false });
    expect(backendCalls()).toBe(0);
    viewer = person("ADMIN");
    expect(await run(action, values)).toMatchObject({ ok: true });
    expect(backendCalls()).toBe(1);
  });
});

describe("a seller's changes", () => {
  it("reach the backend with the signed-in seller's id, never one from the form", async () => {
    viewer = person("SELLER");
    await run(archiveProductAction, { productId: "p", sellerId: "user_other" });
    expect(marketplace.archiveItem).toHaveBeenCalledWith("user_SELLER", "p", false);
    await run(transitionOrderAction, { sellerOrderId: "so", to: "ACCEPTED", sellerId: "user_other" });
    expect(marketplace.moveOrder).toHaveBeenCalledWith("user_SELLER", { sellerOrderId: "so", to: "ACCEPTED" });
  });

  it("wait until two-step sign-in is set up", async () => {
    viewer = person("SELLER", { needsTwoStep: true });
    expect(await run(archiveProductAction, { productId: "p" })).toMatchObject({
      message: expect.stringContaining("two-step"),
    });
    expect(backendCalls()).toBe(0);
  });
});

it("everything a signed-in person does is counted, and passwords separately", async () => {
  viewer = person("CUSTOMER");
  await run(changePasswordAction, {});
  expect(vi.mocked(limitUse).mock.calls).toEqual([
    ["anyAction", "user_CUSTOMER"],
    ["passwordCheck", "user_CUSTOMER"],
  ]);
});

it("text the database can't store is refused, in forms and in addresses", async () => {
  viewer = person("ADMIN");
  const values = { payoutId: "p", reference: "TRF-1\0" };
  expect(await run(markPayoutPaidAction, values)).toMatchObject({ message: /unusual characters/ });
  expect(backendCalls()).toBe(0);
  expect(proxy(new NextRequest("http://localhost/admin/orders?q=%00")).status).toBe(400);
  expect(proxy(new NextRequest("http://localhost/shop?q=100%25")).status).toBe(200);
});

it("only customers apply to open a shop", async () => {
  viewer = person("SELLER");
  expect(await run(submitApplicationAction, {})).toMatchObject({ ok: false, message: /customer accounts/ });
  expect(backendCalls()).toBe(0);
});

it("banned and muted people can't post", async () => {
  const mutedUntil = new Date(Date.now() + 60_000).toISOString();
  for (viewer of [
    person("CUSTOMER", { postingRestriction: "BANNED" }),
    person("CUSTOMER", { postingRestriction: "MUTED", mutedUntil }),
  ])
    for (const action of [askQuestionAction, createReviewAction])
      expect(await run(action, {})).toMatchObject({ ok: false, message: expect.stringContaining("can’t post") });
  expect(backendCalls()).toBe(0);
});

describe("photos", () => {
  const upload = (purpose: string) =>
    run((_, form) => uploadPhotoAction(form), { purpose, photo: new File(["x"], "photo.jpg") });

  it("are added by admins for a category or an item, never for a shop or an application", async () => {
    viewer = person("ADMIN");
    for (const purpose of ["CATEGORY_PHOTO", "PRODUCT_IMAGE"]) expect((await upload(purpose)).ok).toBe(true);
    for (const purpose of ["SHOP_LOGO", "SHOP_BANNER", "APPLICATION_PHOTO"])
      expect((await upload(purpose)).ok).toBe(false);
  });

  it("are added by sellers for their shop, and by customers for an application", async () => {
    viewer = person("CUSTOMER");
    for (const purpose of ["PRODUCT_IMAGE", "SHOP_LOGO", "SHOP_BANNER", "CATEGORY_PHOTO", "SOMETHING"])
      expect((await upload(purpose)).ok).toBe(false);
    expect(backendCalls()).toBe(0);
    expect((await upload("APPLICATION_PHOTO")).ok).toBe(true);
  });

  it("of an application open only for the applicant and for admins with two steps", async () => {
    const saved = { id: "upl_1", ownerId: "user_CUSTOMER", bytes: new Uint8Array([1]), createdAt: new Date() };
    vi.mocked(marketplace.findPhoto).mockResolvedValue({ ...saved, purpose: "APPLICATION_PHOTO" });
    const status = async (who: SessionUser | null) => {
      viewer = who;
      return (await photoResponse("upl_1")).status;
    };
    expect(await status(null)).toBe(404);
    expect(await status(person("SELLER"))).toBe(404);
    expect(await status(person("ADMIN", { needsTwoStep: true }))).toBe(404);
    expect(await status(person("ADMIN"))).toBe(200);
    expect(await status(person("CUSTOMER"))).toBe(200);
    vi.mocked(marketplace.findPhoto).mockResolvedValue({ ...saved, purpose: "PRODUCT_IMAGE" });
    expect(await status(null)).toBe(200);
  });
});
