import { database, transaction, type Tx } from "../database/client";
import type { Fees } from "../rules";
import { audit, notify } from "./messages";

// What admins can change about the whole site.

const ONE = { where: { id: 1 } };

/** Where orders are sent, or an empty text when ordering is turned off. */
export async function getWhatsAppNumber(): Promise<string> {
  return (await database().siteSettings.findUnique(ONE))?.whatsappNumber ?? "";
}

export async function setWhatsAppNumber(adminId: string, whatsappNumber: string): Promise<void> {
  await transaction(async (tx) => {
    const { whatsappNumber: before } = await lockSettings(tx);
    if (before === whatsappNumber) return;
    await tx.siteSettings.update({ ...ONE, data: { whatsappNumber } });
    await audit(tx, adminId, "settings.whatsapp_number", "SETTINGS", "whatsappNumber", {
      before,
      after: whatsappNumber,
    });
  });
}

/** The commission and delivery fee of new orders. */
export async function getFees(db: Tx = database()): Promise<Fees> {
  return feesOf(await db.siteSettings.findUniqueOrThrow(ONE));
}

/** Changes them for orders placed from now on. Sellers are told when the commission changes. */
export async function setFees(adminId: string, after: Fees): Promise<void> {
  await transaction(async (tx) => {
    const before = feesOf(await lockSettings(tx));
    if ((Object.keys(before) as (keyof Fees)[]).every((key) => before[key] === after[key])) return;
    await tx.siteSettings.update({ ...ONE, data: feesOf(after) });
    await audit(tx, adminId, "settings.fees", "SETTINGS", "fees", { before, after: feesOf(after) });
    if (before.commissionRateBps === after.commissionRateBps) return;
    const [old, now] = [before.commissionRateBps / 100, after.commissionRateBps / 100];
    for (const { ownerId } of await tx.shop.findMany({ where: { status: { not: "CLOSED" } } }))
      await notify(tx, ownerId, {
        type: "settings.commission",
        title: `The CeyLiving commission is now ${now}%`,
        href: "/seller/payouts",
        email: {
          text: [
            `From today, CeyLiving keeps ${now}% of the item price of new orders. It was ${old}%.`,
            "Orders placed before now keep the old rate. Delivery fees are still passed to you in full.",
          ],
          label: "See your payouts",
        },
      });
  });
}

const feesOf = ({ commissionRateBps, shippingFeeCents, freeShippingFromCents }: Fees): Fees => ({
  commissionRateBps,
  shippingFeeCents,
  freeShippingFromCents,
});

/** One change at a time, so the audit log always shows what a change really replaced. */
async function lockSettings(tx: Tx) {
  await tx.$queryRaw`SELECT id FROM site_settings WHERE id = 1 FOR UPDATE`;
  return tx.siteSettings.findUniqueOrThrow(ONE);
}
