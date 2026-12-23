import "server-only";
import { findPayoutAccount, listPayouts, unpaidEarnings } from "@ceyliving/backend/marketplace";
import type { Shop } from "@/lib/types";
import { getFees } from "./settings";

export { listPayouts };

export async function sellerPayoutSummary(shop: Shop) {
  const [account, payouts, earnings, fees] = await Promise.all([
    findPayoutAccount(shop.id),
    listPayouts(shop.id),
    unpaidEarnings(shop.id),
    getFees(),
  ]);
  return {
    account,
    payouts,
    onHold: earnings.filter((e) => !e.isReady),
    ready: earnings.filter((e) => e.isReady),
    rateBps: fees.commissionRateBps,
  };
}
