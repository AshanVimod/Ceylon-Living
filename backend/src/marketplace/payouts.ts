import { database, newId, transaction } from "../database/client";
import { UserError } from "../errors";
import { commissionFor, MS, PAYOUT_HOLD_DAYS } from "../rules";
import { audit, notify } from "./messages";
import { rupees } from "./money";
import { plain, toSellerOrder } from "./rows";

// What shops earned, and the bank transfers to them. An admin makes the transfers by hand and records them here.

const DELIVERED = { status: "COMPLETED", completedAt: { not: null }, payoutId: null } as const;

/** Delivered orders of a shop that no payout includes yet, with the day they can be paid. */
export async function unpaidEarnings(shopId: string) {
  const rows = await database().sellerOrder.findMany({
    where: { shopId, ...DELIVERED },
    orderBy: [{ completedAt: "asc" }, { id: "asc" }],
  });
  return rows.map((so) => {
    const payableFrom = new Date(so.completedAt!.getTime() + PAYOUT_HOLD_DAYS * MS.day);
    return {
      sellerOrder: toSellerOrder(so),
      payableFrom,
      isReady: payableFrom <= new Date(),
      netCents: so.subtotalCents + so.shippingCents - commissionFor(so),
    };
  });
}

/** How many shops wait for a bank transfer: a statement is ready, or their orders can go on one. */
export const shopsToPay = (): Promise<number> =>
  database().shop.count({
    where: {
      OR: [
        { payouts: { some: { status: "SCHEDULED" } } },
        {
          payoutAccount: { isNot: null },
          sellerOrders: {
            some: { ...DELIVERED, completedAt: { lte: new Date(Date.now() - PAYOUT_HOLD_DAYS * MS.day) } },
          },
        },
      ],
    },
  });

/** The newest payouts first, of one shop or of all. */
export async function listPayouts(shopId?: string) {
  const rows = await database().payout.findMany({
    where: { shopId },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    include: { sellerOrders: { select: { id: true } } },
  });
  return rows.map(({ sellerOrders, ...row }) => ({ ...plain(row), sellerOrderIds: sellerOrders.map((so) => so.id) }));
}

/** Makes one statement per shop from its delivered orders. An order is never in two statements. Returns how many. */
export async function generatePayouts(adminId: string): Promise<number> {
  const shops = await database().shop.findMany({
    where: { payoutAccount: { isNot: null }, sellerOrders: { some: DELIVERED } },
  });
  let created = 0;
  for (const shop of shops)
    await transaction(async (tx) => {
      // One admin at a time per shop: a second one waits here, then finds nothing left to pay.
      await tx.$queryRaw`SELECT id FROM shops WHERE id = ${shop.id} FOR UPDATE`;
      const periodEnd = new Date();
      const orders = await tx.sellerOrder.findMany({
        where: {
          shopId: shop.id,
          ...DELIVERED,
          completedAt: { lte: new Date(periodEnd.getTime() - PAYOUT_HOLD_DAYS * MS.day) },
        },
        orderBy: { completedAt: "asc" },
      });
      if (!orders.length) return;
      const grossCents = orders.reduce((sum, so) => sum + so.subtotalCents + so.shippingCents, 0);
      const commissionCents = orders.reduce((sum, so) => sum + commissionFor(so), 0);
      const id = newId("payout");
      await tx.payout.create({
        data: {
          id,
          shopId: shop.id,
          periodStart: orders[0]!.completedAt!,
          periodEnd,
          grossCents,
          commissionCents,
          netCents: grossCents - commissionCents,
          status: "SCHEDULED",
        },
      });
      await tx.sellerOrder.updateMany({ where: { id: { in: orders.map((so) => so.id) } }, data: { payoutId: id } });
      await notify(tx, shop.ownerId, {
        type: "payout.scheduled",
        title: "A new payout statement is ready",
        href: "/seller/payouts",
      });
      await audit(tx, adminId, "payout.generated", "PAYOUT", id, { after: { shop: shop.name, orders: orders.length } });
      created++;
    });
  return created;
}

/** An admin made the bank transfer. */
export async function markPayoutPaid(adminId: string, payoutId: string, reference: string): Promise<void> {
  await transaction(async (tx) => {
    const paidAt = new Date();
    const { count } = await tx.payout.updateMany({
      where: { id: payoutId, status: "SCHEDULED" },
      data: { status: "PAID", paidAt, reference },
    });
    if (!count) throw new UserError("Only scheduled payouts can be marked paid.");
    const payout = await tx.payout.findUniqueOrThrow({ where: { id: payoutId }, include: { shop: true } });
    await tx.payoutAccount.updateMany({
      where: { shopId: payout.shopId, verifiedAt: null },
      data: { verifiedAt: paidAt },
    });
    await notify(tx, payout.shop.ownerId, {
      type: "payout.paid",
      title: "Your payout has been sent to your bank",
      href: "/seller/payouts",
      email: {
        text: [
          `We’ve sent ${rupees(payout.netCents)} to your bank account.`,
          "Bank transfers usually arrive within 1 to 2 working days.",
        ],
        label: "See the statement",
      },
    });
    await audit(tx, adminId, "payout.paid", "PAYOUT", payoutId, { reason: `Bank reference ${reference}` });
  });
}
