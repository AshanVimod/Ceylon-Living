import "server-only";
import { findPayoutAccount, listPayouts, unpaidEarnings } from "@ceyliving/backend/marketplace";
import { COMMISSION_RATE_BPS } from "@/lib/config";
import type { Shop } from "@/lib/types";

export { listPayouts };

export async function sellerPayoutSummary(shop: Shop) {
  const [account, payouts, earnings] = await Promise.all([
    findPayoutAccount(shop.id),
    listPayouts(shop.id),
    unpaidEarnings(shop.id),
  ]);
  return {
    account,
    payouts,
    onHold: earnings.filter((e) => !e.isReady),
    ready: earnings.filter((e) => e.isReady),
    rateBps: COMMISSION_RATE_BPS,
  };
}
