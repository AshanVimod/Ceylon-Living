import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { itemId, shopId } from "../../prisma/sample/marketplace";
import { deliverEmails, newBrowser, openSession, useTestDatabase } from "../../test/helpers";
import { database } from "../database/client";
import { MS } from "../rules";
import { removeUnusedPhotos } from "./photos";
import {
  cancelPaidOrder,
  categoriesWithCounts,
  confirmPayment,
  deleteCategory,
  editItemAsAdmin,
  findOrderForAdmin,
  findProductById,
  generatePayouts,
  getFees,
  listCategories,
  makeAdmin,
  moveCategory,
  moveOrder,
  paymentsOverview,
  placeOrder,
  removeAdmin,
  saveCategory,
  saveItem,
  savePhoto,
  searchOrders,
  setFees,
  unpaidEarnings,
  type ItemInput,
} from "./index";

useTestDatabase({ marketplace: true });

// What an admin can change about the site, and what must stay true however two people press buttons together.

const ADMIN = "user_admin";
const SECOND = "user_customer";
const BUYER = "user_customer";
const SELLER = "user_seller";
const MASKS = shopId("ambalangoda-mask-house");
const NAGA = itemId("naga-raksha-mask"); // 3 in stock, LKR 18,500
const reason = "A clear reason for the record";

async function order(quantity = 1) {
  const id = await placeOrder(
    {
      idempotencyKey: crypto.randomUUID(),
      lines: [{ productSlug: "naga-raksha-mask", sku: "NRM-L", quantity, customization: {} }],
      shippingAddress: {
        recipientName: "Nimali Test",
        line1: "1 Lane",
        city: "Kandy",
        district: "Kandy",
        phone: "0719876543",
      },
    },
    BUYER,
  );
  return { id, part: await database().sellerOrder.findFirstOrThrow({ where: { orderId: id } }) };
}
async function paidOrder(reference: string, quantity?: number) {
  const placed = await order(quantity);
  await confirmPayment(ADMIN, placed.id, reference);
  return placed;
}
const stock = async () => (await database().productVariant.findFirstOrThrow({ where: { productId: NAGA } })).stock;
const photo = async (ownerId: string, purpose: "CATEGORY_PHOTO" | "PRODUCT_IMAGE") =>
  savePhoto(
    ownerId,
    purpose,
    await sharp({ create: { width: 300, height: 300, channels: 3, background: "#a3622b" } })
      .jpeg()
      .toBuffer(),
  );
const fulfilled = async (work: Promise<unknown>[]) =>
  (await Promise.allSettled(work)).filter((r) => r.status === "fulfilled").length;
const lastAudit = () => database().auditEntry.findFirstOrThrow({ orderBy: { createdAt: "desc" } });

describe("fees", () => {
  it("apply to new orders only: an order keeps the commission it was placed with", async () => {
    const before = await order();
    await setFees(ADMIN, { commissionRateBps: 1500, shippingFeeCents: 60000, freeShippingFromCents: 9_000_000 });
    const after = await order();
    expect([before.part, after.part]).toMatchObject([
      { commissionRateBps: 1000, shippingCents: 0 },
      { commissionRateBps: 1500, shippingCents: 60000 },
    ]);
    const completedAt = new Date(Date.now() - 30 * MS.day);
    const ids = [before.part.id, after.part.id];
    await database().sellerOrder.updateMany({ where: { id: { in: ids } }, data: { status: "COMPLETED", completedAt } });
    const earned = (await unpaidEarnings(MASKS)).filter((e) => ids.includes(e.sellerOrder.id)).map((e) => e.netCents);
    expect(earned.sort((a, b) => a - b)).toEqual([1_572_500 + 60000, 1_665_000]);
    await generatePayouts(ADMIN);
    const [a, b] = await database().sellerOrder.findMany({ where: { id: { in: ids } } });
    expect(a!.payoutId).toBe(b!.payoutId);
  });

  it("tell the sellers when the commission changes, and refuse impossible values", async () => {
    const fees = await getFees();
    await setFees(ADMIN, { ...fees, shippingFeeCents: 50000 });
    expect(await deliverEmails()).toEqual([]);
    await setFees(ADMIN, { ...fees, commissionRateBps: 1250 });
    const mails = await deliverEmails();
    expect(mails.length).toBeGreaterThan(0);
    expect(mails[0]!.text).toContain("12.5%");
    expect(await lastAudit()).toMatchObject({ action: "settings.fees", actorId: ADMIN });
    await expect(setFees(ADMIN, { ...fees, commissionRateBps: 9000 })).rejects.toThrow();
    expect((await getFees()).commissionRateBps).toBe(1250);
  });
});

describe("categories", () => {
  const input = async () => ({
    name: "Candles & Soap",
    group: "MODERN" as const,
    blurb: "Hand-poured candles and natural soap.",
    subcategories: ["Candles", "Soap"],
    photo: { id: await photo(ADMIN, "CATEGORY_PHOTO"), alt: "A row of candles" },
  });

  it("can be added, renamed and moved, and keep their address", async () => {
    await saveCategory(ADMIN, await input());
    const added = (await listCategories()).at(-1)!;
    expect(added).toMatchObject({ slug: "candles-and-soap", name: "Candles & Soap" });
    await saveCategory(ADMIN, { ...added, name: "Candles" });
    await moveCategory(ADMIN, added.slug, "up");
    expect((await listCategories()).at(-2)).toMatchObject({ slug: "candles-and-soap", name: "Candles" });
    await saveCategory(ADMIN, { ...added, group: "TRADITIONAL" });
    await moveCategory(ADMIN, added.slug, "down"); // the last of its group stays there
    expect((await listCategories()).findIndex((c) => c.slug === added.slug)).toBe(4);
  });

  it("need a free name and the admin's own category photo, which then stays", async () => {
    await expect(saveCategory(ADMIN, { ...(await input()), name: "home décor" })).rejects.toThrow("need fixing");
    const stolen = { id: await photo(SELLER, "PRODUCT_IMAGE"), alt: "Someone else's" };
    await expect(saveCategory(ADMIN, { ...(await input()), photo: stolen })).rejects.toThrow("photo is missing");
    const mine = await input();
    await saveCategory(ADMIN, mine);
    await removeUnusedPhotos(new Date(Date.now() + 3 * MS.day));
    expect(await database().photo.count({ where: { id: mine.photo.id } })).toBe(1);
  });

  it("are deleted only when their items have somewhere to go", async () => {
    const { items } = (await categoriesWithCounts()).find((c) => c.slug === "wood-carvings")!;
    expect(items).toBeGreaterThan(0);
    await expect(deleteCategory(ADMIN, "wood-carvings")).rejects.toThrow("need fixing");
    await expect(deleteCategory(ADMIN, "wood-carvings", "wood-carvings")).rejects.toThrow("need fixing");
    await deleteCategory(ADMIN, "wood-carvings", "home-decor");
    expect(await findProductById(NAGA)).toMatchObject({ categorySlug: "home-decor", subcategory: "" });
    await expect(deleteCategory(ADMIN, "wood-carvings", "home-decor")).rejects.toThrow("not found");
    await expect(database().category.delete({ where: { slug: "home-decor" } })).rejects.toThrow();
  });

  it("never lose an item that is saved at the moment its category is deleted", async () => {
    const input = await formOf(NAGA);
    const saving = saveItem(SELLER, { productId: NAGA, intent: "submit", input });
    const [saved] = await Promise.allSettled([saving, deleteCategory(ADMIN, "wood-carvings", "home-decor")]);
    expect((await findProductById(NAGA))!.categorySlug).toBe("home-decor");
    if (saved.status === "rejected") expect(String(saved.reason)).toContain("need fixing");
  });
});

describe("cancelling a paid order", () => {
  const cancel = (sellerOrderId: string, restock = false) => cancelPaidOrder(ADMIN, { sellerOrderId, reason, restock });

  it("asks for a refund, tells both sides and puts the items back only when asked", async () => {
    const first = await paidOrder("TRF-A1");
    await moveOrder(SELLER, { sellerOrderId: first.part.id, to: "ACCEPTED" });
    await deliverEmails();
    await cancel(first.part.id, true);
    expect(await stock()).toBe(3);
    expect((await paymentsOverview()).toRefund.map((r) => r.order.id)).toEqual([first.id]);
    const mails = await deliverEmails();
    expect(mails).toHaveLength(2);
    expect(mails.every((m) => m.text.includes(reason))).toBe(true);
    await expect(cancel(first.part.id)).rejects.toThrow("can’t be cancelled");
    await cancel((await paidOrder("TRF-A2")).part.id);
    expect(await stock()).toBe(2);
    await expect(
      moveOrder(SELLER, { sellerOrderId: first.part.id, to: "DISPATCHED", courierName: "Demo" }),
    ).rejects.toThrow();
  });

  it("is not for orders without a payment", async () => {
    await expect(cancel((await order()).part.id)).rejects.toThrow("can’t be cancelled");
  });

  it("never happens to an order that is paid out, also at the same moment", async () => {
    for (let i = 0; i < 4; i++) {
      const { part } = await paidOrder(`TRF-B${i}`);
      const completedAt = new Date(Date.now() - 30 * MS.day);
      await database().sellerOrder.update({ where: { id: part.id }, data: { status: "COMPLETED", completedAt } });
      await Promise.allSettled([generatePayouts(ADMIN), cancel(part.id, true)]);
      const { status, payoutId } = await database().sellerOrder.findUniqueOrThrow({ where: { id: part.id } });
      expect(status === "CANCELLED").toBe(payoutId === null);
      if (payoutId) await expect(cancel(part.id)).rejects.toThrow("payout already includes");
      await database().productVariant.updateMany({ where: { productId: NAGA }, data: { stock: 3 } });
    }
  });

  it("finds the order by number, name, phone and state", async () => {
    const { id } = await paidOrder("TRF-C1");
    const { orderNumber } = (await findOrderForAdmin(id))!.order;
    for (const q of [orderNumber.toLowerCase(), "nimali", "+94 71 987 6543", "trf-c1"])
      expect((await searchOrders({ q })).orders.map((o) => o.order.id)).toEqual([id]);
    expect((await searchOrders({ q: "nimali", status: "NEW" })).total).toBe(1);
    expect((await searchOrders({ q: "nimali", status: "DISPATCHED" })).total).toBe(0);
    expect((await searchOrders({ q: "%" })).total).toBe(0);
  });
});

/** What the item form would send back for a saved item, unchanged. */
async function formOf(id: string): Promise<ItemInput> {
  const p = (await findProductById(id))!;
  return {
    title: p.title,
    categorySlug: p.categorySlug,
    subcategory: p.subcategory,
    description: p.description,
    materials: p.materials,
    materialNote: p.materialNote,
    styles: p.styles,
    tags: p.tags,
    type: p.type,
    processingDays: p.processingDays,
    dimensions: p.dimensions,
    care: p.care,
    isHeritage: p.isHeritage,
    isEcoFriendly: p.isEcoFriendly,
    images: p.images,
    variants: p.variants.map((v) => ({
      sku: v.sku,
      label: v.label,
      price: v.priceCents,
      compareAt: v.compareAtPriceCents,
      stock: v.stock,
      stockSeen: v.stock,
    })),
    customization: (p.customization ?? []).map((f) => ({ ...f, options: f.options ?? [] })),
  };
}

describe("editing a seller's item", () => {
  it("keeps its status and address, tells the seller and records what changed", async () => {
    const before = (await findProductById(NAGA))!;
    const form = await formOf(NAGA);
    await editItemAsAdmin(ADMIN, { productId: NAGA, reason, input: { ...form, title: "Naga mask, corrected" } });
    const after = (await findProductById(NAGA))!;
    expect(after).toMatchObject({ title: "Naga mask, corrected", slug: before.slug, status: before.status });
    const [mail] = await deliverEmails();
    expect(mail!.text).toContain(reason);
    expect(await lastAudit()).toMatchObject({ action: "product.edited", reason });
    await expect(
      editItemAsAdmin(ADMIN, { productId: NAGA, reason, input: { ...form, title: after.title } }),
    ).rejects.toThrow("haven’t changed");
  });

  it("is not for drafts, removed items or categories that are gone", async () => {
    const input = await formOf(NAGA);
    for (const status of ["DRAFT", "REMOVED"] as const) {
      await database().product.update({ where: { id: NAGA }, data: { status } });
      await expect(editItemAsAdmin(ADMIN, { productId: NAGA, reason, input })).rejects.toThrow("can’t be edited");
    }
    await database().product.update({ where: { id: NAGA }, data: { status: "ACTIVE" } });
    const gone = { ...input, categorySlug: "gone" };
    await expect(editItemAsAdmin(ADMIN, { productId: NAGA, reason, input: gone })).rejects.toThrow("need fixing");
    await expect(saveItem(SELLER, { productId: NAGA, intent: "submit", input: gone })).rejects.toThrow("need fixing");
  });

  it("doesn't undo a change someone else made while the form was open", async () => {
    const input = await formOf(NAGA);
    const { updatedAt: version } = (await findProductById(NAGA))!;
    await editItemAsAdmin(ADMIN, { productId: NAGA, version, reason, input: { ...input, title: "Corrected title" } });
    await expect(saveItem(SELLER, { productId: NAGA, version, intent: "submit", input })).rejects.toThrow(
      "was changed",
    );
    expect((await findProductById(NAGA))!.title).toBe("Corrected title");
  });

  it("doesn't bring back stock that was sold while the form was open", async () => {
    const form = await formOf(NAGA); // 3 in stock
    await order(2);
    const more = { ...form, variants: form.variants.map((v) => ({ ...v, stock: v.stock + 5 })) };
    await saveItem(SELLER, { productId: NAGA, intent: "submit", input: more });
    expect(await stock()).toBe(6);
  });

  it("never sells more than there is while someone saves the item", async () => {
    const form = await formOf(NAGA);
    const work = [
      order(),
      order(),
      order(),
      order(),
      saveItem(SELLER, { productId: NAGA, intent: "submit", input: form }),
    ];
    await Promise.allSettled(work);
    const sold = await database().orderItem.count({
      where: { productId: NAGA, stockReserved: true, sellerOrder: { status: "PENDING_PAYMENT" } },
    });
    expect((await stock()) + sold).toBe(3);
  });
});

describe("taking admin access away", () => {
  it("signs the person out, tells them why and makes them a customer", async () => {
    await makeAdmin(ADMIN, SECOND, reason);
    await openSession(newBrowser(), SECOND);
    await deliverEmails();
    await removeAdmin(ADMIN, SECOND, reason);
    expect(await database().user.findUniqueOrThrow({ where: { id: SECOND } })).toMatchObject({ role: "CUSTOMER" });
    expect(await database().session.count({ where: { userId: SECOND } })).toBe(0);
    expect((await deliverEmails())[0]!.text).toContain(reason);
    await expect(removeAdmin(ADMIN, SECOND, reason)).rejects.toThrow("isn’t an admin");
  });

  it("always leaves one admin, also when two remove each other at the same moment", async () => {
    await expect(removeAdmin(ADMIN, ADMIN, reason)).rejects.toThrow("your own access");
    await expect(removeAdmin(SELLER, ADMIN, reason)).rejects.toThrow("Only admins");
    await makeAdmin(ADMIN, SECOND, reason);
    expect(await fulfilled([removeAdmin(ADMIN, SECOND, reason), removeAdmin(SECOND, ADMIN, reason)])).toBe(1);
    expect(await database().user.count({ where: { role: "ADMIN" } })).toBe(1);
  });
});
