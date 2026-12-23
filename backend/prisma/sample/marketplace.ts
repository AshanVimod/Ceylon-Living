import type { Database, Prisma } from "../../src/database/client";
import type { SellerOrderStatus } from "../../src/database/generated/client";
import { bankDetailsOf } from "../../src/marketplace/shops";
import { MS } from "../../src/rules";
import { encrypt } from "../../src/security/encryption";
import { sampleItems, type SampleItem } from "./items";
import { sampleShops } from "./shops";

// The sample shops, items, orders, reviews and questions, for development and tests. Every time is counted from
// `now`, so "delivered 3 days ago" stays true whenever they are added.

/** The day the dates in items.ts were written for. */
const WRITTEN = Date.parse("2026-10-22");

const OWNERS: Record<string, string> = {
  "ambalangoda-mask-house": "user_seller",
  "pol-katu-lanka": "user_seller_suspended",
};
const SUSPENDED = "pol-katu-lanka";

const ADDRESS = {
  recipientName: "Anushka Perera",
  line1: "24 Temple Road",
  city: "Nugegoda",
  district: "Colombo",
  postalCode: "10250",
  phone: "0771234567",
};

export const shopId = (slug: string) => `shop_${slug}`;
export const itemId = (slug: string) => `prod_${slug}`;

export async function addSampleMarketplace(db: Database, now: Date): Promise<void> {
  const daysAgo = (days: number) => new Date(now.getTime() - days * MS.day);
  const shift = Math.floor((now.getTime() - WRITTEN) / MS.day) * MS.day;
  const moved = (date: string) => new Date(Date.parse(date) + shift);

  await db.shop.createMany({
    data: sampleShops.map(({ logo, banner, portrait, ...shop }) => ({
      ...shop,
      id: shopId(shop.slug),
      ownerId: OWNERS[shop.slug] ?? `user_owner_${shop.slug}`,
      logoPhotoId: logo.id,
      logoAlt: logo.alt,
      bannerPhotoId: banner.id,
      bannerAlt: banner.alt,
      portraitPhotoId: portrait?.id,
      portraitAlt: portrait?.alt,
      status: shop.slug === SUSPENDED ? "SUSPENDED" : "ACTIVE",
      statusReason:
        shop.slug === SUSPENDED ? "Listings used photos that belong to another maker. Under review." : undefined,
      createdAt: daysAgo(300),
      updatedAt: daysAgo(30),
    })),
  });
  await db.payoutAccount.createMany({
    data: sampleShops.map((shop) => ({
      shopId: shopId(shop.slug),
      bankName: "Demo Bank",
      branch: "Demo",
      accountName: shop.ownerName,
      accountLast4: "4821",
      accountNumber: encrypt("000000004821", bankDetailsOf(shopId(shop.slug))),
      createdAt: daysAgo(300),
      updatedAt: daysAgo(30),
    })),
  });

  await db.product.createMany({
    data: sampleItems.map(({ shopSlug, publishedAt, reviews, images, variants, customization, ...item }) => {
      void [reviews, images, variants, customization]; // rows of their own, below
      const published = moved(publishedAt);
      return {
        ...item,
        id: itemId(item.slug),
        shopId: shopId(shopSlug),
        status: "ACTIVE" as const,
        publishedAt: published,
        createdAt: published,
        updatedAt: daysAgo(5),
      };
    }),
  });
  const partsOf = <T, R>(list: (item: SampleItem) => T[] | undefined, row: (part: T) => R) =>
    sampleItems.flatMap((item) =>
      (list(item) ?? []).map((part, position) => ({ ...row(part), position, productId: itemId(item.slug) })),
    );
  await db.productImage.createMany({
    data: partsOf(
      (i) => i.images,
      ({ id, alt }) => ({ photoId: id, alt }),
    ),
  });
  await db.productVariant.createMany({
    data: partsOf(
      (i) => i.variants,
      (v) => v,
    ),
  });
  await db.customizationField.createMany({
    data: partsOf(
      (i) => i.customization,
      ({ options = [], ...field }) => ({ ...field, options }),
    ),
  });

  const orders: Prisma.OrderCreateManyInput[] = [];
  const sellerOrders: Prisma.SellerOrderCreateManyInput[] = [];
  const orderItems: Prisma.OrderItemCreateManyInput[] = [];
  const reviews: Prisma.ReviewCreateManyInput[] = [];
  const addOrder = (
    item: SampleItem,
    order: { customerId: string; status: SellerOrderStatus; placedAt: Date; completedAt?: Date },
  ) => {
    const { customerId, status, placedAt, completedAt } = order;
    const n = String(101 + orders.length).padStart(6, "0");
    const variant = item.variants[0]!;
    const sent = status === "DISPATCHED" || status === "COMPLETED";
    const amounts = { subtotalCents: variant.priceCents, shippingCents: 45000 };
    orders.push({
      ...amounts,
      id: `order_${n}`,
      orderNumber: `CM-2026-${n}`,
      customerId,
      shippingAddress: ADDRESS,
      totalCents: amounts.subtotalCents + amounts.shippingCents,
      placedAt,
      paymentStatus: "PAID",
      paidAt: placedAt,
    });
    sellerOrders.push({
      ...amounts,
      id: `so_${n}`,
      orderId: `order_${n}`,
      shopId: shopId(item.shopSlug),
      commissionRateBps: 1000,
      status,
      acceptedAt: status === "NEW" ? undefined : placedAt,
      ...(sent && { courierName: "Pronto Lanka", trackingRef: `PL${n}`, dispatchedAt: placedAt }),
      completedAt,
      updatedAt: completedAt ?? placedAt,
    });
    orderItems.push({
      id: `item_${n}`,
      sellerOrderId: `so_${n}`,
      productId: itemId(item.slug),
      variantSku: variant.sku,
      productTitle: item.title,
      variantLabel: variant.label,
      unitPriceCents: variant.priceCents,
      quantity: 1,
    });
    return `item_${n}`;
  };

  // Every review belongs to a delivered order. The reviewers are in people.ts, in the order they first appear here.
  const reviewers = new Map([["Anushka P.", "user_customer"]]);
  for (const item of sampleItems)
    for (const { customerName, rating, comment, date } of item.reviews) {
      const authorId = reviewers.get(customerName) ?? `user_reviewer_${reviewers.size}`;
      reviewers.set(customerName, authorId);
      const createdAt = moved(`${date}T10:00:00.000Z`);
      const orderItemId = addOrder(item, {
        customerId: authorId,
        status: "COMPLETED",
        placedAt: new Date(createdAt.getTime() - 10 * MS.day),
        completedAt: new Date(createdAt.getTime() - 2 * MS.day),
      });
      reviews.push({
        id: `review_${orderItemId}`,
        productId: itemId(item.slug),
        shopId: shopId(item.shopSlug),
        orderItemId,
        authorId,
        authorName: customerName,
        rating,
        comment,
        createdAt,
      });
    }

  // The sample customer's own orders: one delivered and not reviewed, one on its way, one new.
  const customerId = "user_customer";
  const item = (slug: string) => sampleItems.find((i) => i.slug === slug)!;
  addOrder(item("macrame-plant-hanger"), {
    customerId,
    status: "COMPLETED",
    placedAt: daysAgo(12),
    completedAt: daysAgo(5),
  });
  addOrder(item("mayura-raksha-wall-mask"), { customerId, status: "DISPATCHED", placedAt: daysAgo(4) });
  const onItsWay = orders.at(-1)!.orderNumber;
  addOrder(item("carved-elephant-family"), { customerId, status: "NEW", placedAt: daysAgo(1) });

  await db.order.createMany({ data: orders });
  await db.sellerOrder.createMany({ data: sellerOrders });
  await db.orderItem.createMany({ data: orderItems });
  await db.review.createMany({ data: reviews });
  // The next real order gets the next number.
  await db.$executeRaw`SELECT setval('order_numbers', ${100 + orders.length})`;

  await db.sellerApplication.create({
    data: {
      id: "app_tharindu",
      userId: "user_applicant",
      applicantName: "Tharindu Silva",
      phone: "0712345678",
      businessType: "INDIVIDUAL",
      shopName: "Matale Laksha Works",
      craft: "Laksha lacquerware turned on a hand lathe",
      categorySlugs: ["sri-lankan-handicrafts", "home-decor"],
      addressLine1: "42 Kandy Road",
      city: "Matale",
      district: "Matale",
      postalCode: "21000",
      story:
        "My family has turned and lacquered wood in Matale for three generations. I make bowls, boxes and walking sticks with the traditional red, yellow and black bands, using lac and natural pigments.",
      workPhotoIds: ["1786468539104-e03f3ae580ea", "1759523121247-76be6b3490b2", "1788296817269-8df0458ab799"],
      acceptedTermsAt: daysAgo(3),
      status: "PENDING",
      createdAt: daysAgo(3),
      updatedAt: daysAgo(3),
    },
  });
  const maskHouse = shopId("ambalangoda-mask-house");
  await db.productQuestion.createMany({
    data: [
      {
        id: "q_naga_size",
        productId: itemId("naga-raksha-mask"),
        shopId: maskHouse,
        authorId: customerId,
        authorName: "Anushka Perera",
        body: "Is the large mask heavy enough to need two hooks on a plaster wall?",
        createdAt: daysAgo(6),
      },
      {
        id: "q_gurulu_colour",
        productId: itemId("gurulu-raksha-mask"),
        shopId: maskHouse,
        authorId: "user_reviewer_1",
        authorName: "Tom H.",
        body: "Are the blue wings painted or made from real feathers?",
        createdAt: daysAgo(2),
      },
    ],
  });
  await db.productAnswer.create({
    data: {
      id: "a_naga_size",
      questionId: "q_naga_size",
      authorId: "user_seller",
      authorRole: "SELLER",
      body: "One strong hook is enough. The large mask weighs about 1.2 kg and has a fixed hanging loop on the back.",
      createdAt: daysAgo(5),
    },
  });
  await db.notification.create({
    data: {
      id: "notif_seed_shipped",
      userId: customerId,
      type: "order.dispatched",
      title: "Your Mayura Raksha wall mask is on its way",
      href: `/account/orders/${onItsWay}`,
      createdAt: daysAgo(3),
    },
  });
  // Not a real number: no Sri Lankan number starts with +94 0. An admin sets the real one.
  await db.siteSettings.update({ where: { id: 1 }, data: { whatsappNumber: "94000000000" } });
}
