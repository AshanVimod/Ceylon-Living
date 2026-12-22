import "server-only";
import { COMMISSION_RATE_BPS, MS, PAYOUT_HOLD_DAYS } from "@/lib/config";
import type { Payout, SellerOrder, Shop } from "@/lib/types";
import { mockData } from "@/mocks/db";
import { findPayoutAccount } from "./shops";

/** CeyLiving's share of the item price. Delivery fees go to the seller in full. */
export function commissionFor(so: Pick<SellerOrder, "subtotalCents">): number {
  return Math.round((so.subtotalCents * COMMISSION_RATE_BPS) / 10_000);
}

/** Delivered orders of a shop that no payout includes yet, with the day they can be paid. */
export function unpaidEarnings(shopId: string) {
  const now = new Date();
  return mockData()
    .sellerOrders.filter((so) => so.shopId === shopId && so.status === "COMPLETED" && so.completedAt && !so.payoutId)
    .sort((a, b) => a.completedAt!.localeCompare(b.completedAt!))
    .map((so) => {
      const payableFrom = new Date(Date.parse(so.completedAt!) + PAYOUT_HOLD_DAYS * MS.day);
      const netCents = so.subtotalCents + so.shippingCents - commissionFor(so);
      return { sellerOrder: so, payableFrom, isReady: payableFrom <= now, netCents };
    });
}

const newestFirst = (a: Payout, b: Payout) => b.createdAt.localeCompare(a.createdAt);

export async function listPayouts(): Promise<Payout[]> {
  return mockData().payouts.toSorted(newestFirst);
}

export async function sellerPayoutSummary(shop: Shop) {
  const earnings = unpaidEarnings(shop.id);
  return {
    account: await findPayoutAccount(shop.id),
    payouts: (await listPayouts()).filter((p) => p.shopId === shop.id),
    onHold: earnings.filter((e) => !e.isReady),
    ready: earnings.filter((e) => e.isReady),
    rateBps: COMMISSION_RATE_BPS,
  };
}
