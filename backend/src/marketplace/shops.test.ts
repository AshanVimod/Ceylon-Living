import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { itemId, shopId } from "../../prisma/sample/marketplace";
import { deliverEmails, useTestDatabase } from "../../test/helpers";
import { findPerson } from "../accounts/people";
import { database } from "../database/client";
import type { PhotoPurpose } from "../database/generated/client";
import { MS, USE_LIMITS } from "../rules";
import { removeUnusedPhotos } from "./photos";
import {
  archiveItem,
  decideApplication,
  decideItem,
  decideShop,
  findPhoto,
  findShopByOwner,
  publicProducts,
  publicShops,
  saveItem,
  findPayoutAccount,
  exportMyData,
  savePayoutAccount,
  savePhoto,
  submitApplication,
  updateShop,
  type ItemInput,
} from "./index";

useTestDatabase({ marketplace: true });

// The promise of the marketplace: people apply, an admin decides, and only then can they sell.

const ADMIN = "user_admin";
const MAKER = "user_customer";
const reason = "A clear reason for the record";
const story = "I have carved wood by hand with my family in our village workshop for many years.";
const picture = await sharp({ create: { width: 640, height: 480, channels: 3, background: "#a3622b" } })
  .withExif({ IFD0: { Copyright: "Secret place" } })
  .jpeg()
  .toBuffer();
const photo = (ownerId: string, purpose: PhotoPurpose) => savePhoto(ownerId, purpose, picture);

async function apply(userId = MAKER) {
  const workPhotoIds = [];
  for (let i = 0; i < 3; i++) workPhotoIds.push(await photo(userId, "APPLICATION_PHOTO"));
  await submitApplication(userId, {
    applicantName: "Test Maker",
    phone: "0771234567",
    businessType: "INDIVIDUAL",
    shopName: "Kandy Batik House", // the name of a shop that already exists
    craft: "Hand-carved wood",
    categorySlugs: ["wood-carvings"],
    address: { line1: "1 Lane", city: "Kandy", district: "Kandy" },
    story,
    workPhotoIds,
  });
  return database().sellerApplication.findFirstOrThrow({ where: { userId, status: "PENDING" } });
}

const item = async (ownerId: string, title = "Test carved bowl"): Promise<ItemInput> => ({
  title,
  categorySlug: "wood-carvings",
  subcategory: "",
  description: "A small bowl, carved by hand from local wood and finished with natural oil.",
  materials: ["wood"],
  materialNote: "",
  styles: [],
  tags: [],
  type: "READY_TO_SHIP",
  dimensions: "",
  care: "",
  isHeritage: false,
  isEcoFriendly: false,
  images: [{ id: await photo(ownerId, "PRODUCT_IMAGE"), alt: "A carved wooden bowl" }],
  variants: [{ label: "Standard", price: 250000, stock: 3 }],
  customization: [],
});
const submit = async (ownerId: string, title?: string) =>
  saveItem(ownerId, { intent: "submit", input: await item(ownerId, title) });
const isPublic = async (slug: string) => (await publicProducts()).some((p) => p.slug === slug);
const roleOf = async (id: string) => (await findPerson(id))?.role;

describe("opening a shop", () => {
  it("needs an application, and nothing can be sold while it waits", async () => {
    await expect(submit(MAKER)).rejects.toThrow("You don’t have a shop yet.");
    await apply();
    expect([await roleOf(MAKER), await findShopByOwner(MAKER)]).toEqual(["CUSTOMER", undefined]);
    await expect(submit(MAKER)).rejects.toThrow("You don’t have a shop yet.");
    await expect(apply()).rejects.toThrow("already have an application");
  });

  it("goes from application to an item on sale", async () => {
    const { id } = await apply();
    const both = [1, 2].map(() => decideApplication(ADMIN, { applicationId: id, decision: "approve" }));
    expect((await Promise.allSettled(both)).filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await roleOf(MAKER)).toBe("SELLER");
    const shop = (await findShopByOwner(MAKER))!;
    expect(shop).toMatchObject({ status: "DRAFT", slug: "kandy-batik-house-2" });
    expect((await deliverEmails()).map((e) => e.subject)).toEqual(["Your CeyLiving shop is approved"]);

    const status = await updateShop(MAKER, {
      name: "Test Maker Studio",
      slug: "test-maker-studio",
      craft: shop.craft,
      district: "Kandy",
      story,
      dispatchDays: "2 to 4 days",
      returnPolicy: "Returns within 7 days.",
      logo: { id: await photo(MAKER, "SHOP_LOGO"), alt: "The shop logo" },
      banner: { id: await photo(MAKER, "SHOP_BANNER"), alt: "The workshop" },
    });
    expect(status).toBe("DRAFT");
    expect(await submit(MAKER)).toBe("PENDING_REVIEW");
    const bank = { accountName: "Test Maker", bankName: "Demo Bank", branch: "Kandy", accountNumber: "123456789" };
    await savePayoutAccount(MAKER, bank);
    expect((await findShopByOwner(MAKER))!.status).toBe("ACTIVE");
    const account = await database().payoutAccount.findUniqueOrThrow({ where: { shopId: shop.id } });
    expect([account.accountLast4, JSON.stringify(account)]).toEqual(["6789", expect.not.stringContaining("12345")]);
    expect(await findPayoutAccount(shop.id)).not.toHaveProperty("accountNumber");
    expect(JSON.stringify(await exportMyData(MAKER))).not.toContain(account.accountNumber);

    expect(await isPublic("test-carved-bowl")).toBe(false);
    const { id: productId } = await database().product.findFirstOrThrow({ where: { shopId: shop.id } });
    await decideItem(ADMIN, { productId, decision: "approve" });
    expect(await isPublic("test-carved-bowl")).toBe(true);
  });

  it("gives no shop to a rejected applicant, who has to wait before applying again", async () => {
    const { id } = await apply();
    await decideApplication(ADMIN, { applicationId: id, decision: "reject", reason });
    expect([await roleOf(MAKER), await findShopByOwner(MAKER)]).toEqual(["CUSTOMER", undefined]);
    await expect(apply()).rejects.toThrow("30 days after");
  });
});

describe("a seller", () => {
  const SELLER = "user_seller"; // with several approved items
  const OTHERS = itemId("macrame-plant-hanger");

  it("can't change another shop's item or use someone else's photo", async () => {
    await expect(archiveItem(SELLER, OTHERS, false)).rejects.toThrow("Item not found");
    const input = await item(SELLER);
    await expect(saveItem(SELLER, { productId: OTHERS, intent: "submit", input })).rejects.toThrow("not found");
    const stolen = { ...input, images: [{ id: await photo("user_applicant", "PRODUCT_IMAGE"), alt: "Not mine" }] };
    await expect(saveItem(SELLER, { intent: "submit", input: stolen })).rejects.toThrow("photo is missing");
    const wrongPlace = { ...input, images: [{ id: await photo(SELLER, "SHOP_LOGO"), alt: "A logo" }] };
    await expect(saveItem(SELLER, { intent: "submit", input: wrongPlace })).rejects.toThrow("photo is missing");
  });

  it("publishes at once after enough approved items, and two items never share an address", async () => {
    expect(await submit(SELLER, "Carved elephant family")).toBe("ACTIVE");
    expect(await isPublic("carved-elephant-family-2")).toBe(true);
  });

  it("disappears from the site with all items when an admin suspends the shop", async () => {
    const shop = shopId("ambalangoda-mask-house");
    await decideItem(ADMIN, { productId: itemId("naga-raksha-mask"), decision: "remove", reason });
    expect(await isPublic("naga-raksha-mask")).toBe(false);
    await decideShop(ADMIN, { shopId: shop, decision: "suspend", reason });
    expect(await isPublic("gurulu-raksha-mask")).toBe(false);
    expect((await publicShops()).some((s) => s.id === shop)).toBe(false);
    await expect(decideShop(ADMIN, { shopId: shop, decision: "close", reason })).rejects.toThrow("open order");
    const log = await database().auditEntry.findMany({ orderBy: { createdAt: "asc" } });
    expect(log.map((e) => e.action)).toEqual(["product.remove", "shop.suspend"]);
  });
});

describe("photos", () => {
  it("are written again as a clean JPEG, without hidden details", async () => {
    const saved = (await findPhoto(await photo(MAKER, "APPLICATION_PHOTO")))!;
    const meta = await sharp(saved.bytes).metadata();
    expect(meta).toMatchObject({ format: "jpeg", width: 640, height: 480 });
    expect(meta.exif).toBeUndefined();
    expect(Buffer.from(saved.bytes).includes("Secret place")).toBe(false);
  });

  it("must really be photos", async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900"/>');
    const cut = picture.subarray(0, 400);
    const tiny = await sharp(picture).resize(50).toBuffer();
    for (const bad of [svg, cut, tiny, Buffer.from([0xff, 0xd8, 0xff, 0, 1]), Buffer.from("<html>")])
      await expect(savePhoto(MAKER, "PRODUCT_IMAGE", bad)).rejects.toThrow("can’t be used");
    expect(await findPhoto("../../etc/passwd")).toBeNull();
  });

  it("are removed when nothing uses them, and can't be added without end", async () => {
    await apply();
    const unused = await photo(MAKER, "APPLICATION_PHOTO");
    expect(await removeUnusedPhotos()).toBe(0);
    expect(await removeUnusedPhotos(new Date(Date.now() + 3 * MS.day))).toBe(1);
    expect(await findPhoto(unused)).toBeNull();
    expect(await database().photo.count()).toBe(3);
    await database().rateLimit.updateMany({ data: { count: USE_LIMITS.photo.max } });
    await expect(photo(MAKER, "APPLICATION_PHOTO")).rejects.toThrow("many times");
  });
});
