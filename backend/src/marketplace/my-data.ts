import { addressesOf, anonymisePerson, findPerson, type Person } from "../accounts/people";
import { database, transaction } from "../database/client";
import { UserError } from "../errors";
import { limitUse } from "../security/attempts";
import { applicationsOf } from "./applications";
import { questionsByAuthor, reviewsByAuthor } from "./community";
import { notificationsOf } from "./messages";
import { OPEN_STATUSES, ordersOfCustomer } from "./orders";
import { requestsOfCustomer } from "./requests";
import { plain } from "./rows";

// People's right to their own data: get a copy of all of it, or have it removed.

const FORMER = "Former customer";

/** Everything the site holds about one person. */
export async function exportMyData(userId: string) {
  await limitUse("dataCopy", userId);
  const db = database();
  const [profile, addresses, orders, reviews, questions, reports, applications, accounts, requests, news, shops] =
    await Promise.all([
      findPerson(userId),
      addressesOf(userId),
      ordersOfCustomer(userId),
      reviewsByAuthor(userId),
      questionsByAuthor(userId),
      db.report.findMany({ where: { reporterId: userId } }),
      applicationsOf(userId),
      db.payoutAccount.findMany({ where: { shop: { ownerId: userId } }, omit: { accountNumber: true } }),
      requestsOfCustomer(userId),
      notificationsOf(userId, 10_000),
      db.shop.findMany({ select: { id: true, name: true } }),
    ]);
  const shopName = new Map(shops.map((s) => [s.id, s.name]));
  return {
    exportedAt: new Date().toISOString(),
    profile,
    addresses,
    orders: orders.map(({ order, sellerOrders }) => ({
      ...order,
      deliveries: sellerOrders.map(({ sellerOrder: so, items }) => ({
        shop: shopName.get(so.shopId),
        status: so.status,
        courier: so.courierName,
        tracking: so.trackingRef,
        items,
      })),
    })),
    reviews,
    questions,
    reportsMade: plain(reports),
    shopApplications: applications,
    payoutAccounts: plain(accounts),
    customRequests: requests,
    notifications: news.items,
  };
}

/** Removes the person's details. Orders stay for the accounts, without the name, address or phone number. */
export async function deleteMyAccount({ id, role }: Pick<Person, "id" | "role">): Promise<void> {
  if (role === "ADMIN") throw new UserError("Admin accounts can’t be deleted from here. Ask another admin.");
  await transaction(async (tx) => {
    // Nobody can place an order or open a shop with this account while it is being deleted.
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${id} FOR UPDATE`;
    if (await tx.shop.count({ where: { ownerId: id, status: { not: "CLOSED" } } }))
      throw new UserError("Close your shop before deleting your account. Contact us to close it.");
    const orders = await tx.order.findMany({ where: { customerId: id }, include: { sellerOrders: true } });
    const waiting = (status: string) =>
      [...OPEN_STATUSES, "CANCELLED"].includes(status as (typeof OPEN_STATUSES)[number]);
    if (orders.some((o) => o.paymentStatus !== "EXPIRED" && o.sellerOrders.some((so) => waiting(so.status))))
      throw new UserError("You have orders or refunds on their way. You can delete your account once they’ve arrived.");

    for (const { id: orderId, shippingAddress } of orders) {
      const { district } = shippingAddress as { district: string };
      const kept = { recipientName: FORMER, line1: "", city: "", district, phone: "" };
      await tx.order.update({ where: { id: orderId }, data: { shippingAddress: kept } });
    }
    await tx.review.updateMany({ where: { authorId: id }, data: { authorName: FORMER } });
    await tx.productQuestion.updateMany({ where: { authorId: id }, data: { authorName: FORMER } });
    await tx.customRequest.updateMany({ where: { customerId: id }, data: { customerName: FORMER } });
    await tx.sellerApplication.updateMany({
      where: { userId: id, status: { in: ["PENDING", "NEEDS_CHANGES"] } },
      data: { status: "WITHDRAWN" },
    });
    await tx.sellerApplication.updateMany({
      where: { userId: id },
      data: {
        applicantName: FORMER,
        phone: "",
        businessRegNo: null,
        addressLine1: "",
        addressLine2: null,
        city: "",
        postalCode: null,
        socialUrl: null,
        workPhotoIds: [],
      },
    });
    await tx.photo.deleteMany({ where: { ownerId: id, purpose: "APPLICATION_PHOTO" } });
    await tx.payoutAccount.deleteMany({ where: { shop: { ownerId: id } } });
    await tx.shop.updateMany({ where: { ownerId: id }, data: { ownerName: FORMER } });
    await tx.notification.deleteMany({ where: { userId: id } });
    await tx.helpfulVote.deleteMany({ where: { userId: id } });
    await anonymisePerson(id, tx);
  });
}
