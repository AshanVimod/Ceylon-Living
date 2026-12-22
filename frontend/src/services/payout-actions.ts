"use server";

import { refresh } from "next/cache";
import type { ActionResult, ActionState } from "@/lib/action-result";
import { payoutPaidSchema } from "@/lib/validation/more";
import { mockData } from "@/mocks/db";
import { formToObject, newId, parseInput, requireAdmin, runAction, UserError } from "./action-helpers";
import { audit } from "./audit";
import { notify } from "./notifications";
import { commissionFor, unpaidEarnings } from "./payouts";

/** Makes one statement per shop from its delivered orders. An order is never in two statements. */
export async function generatePayoutsAction(): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireAdmin();
    const { shops, payouts, payoutAccounts } = mockData();
    const now = new Date().toISOString();
    let created = 0;
    for (const shop of shops) {
      const orders = unpaidEarnings(shop.id)
        .filter((e) => e.isReady)
        .map((e) => e.sellerOrder);
      if (!orders.length || !payoutAccounts.some((a) => a.shopId === shop.id)) continue;
      const grossCents = orders.reduce((sum, so) => sum + so.subtotalCents + so.shippingCents, 0);
      const commissionCents = orders.reduce((sum, so) => sum + commissionFor(so), 0);
      const id = newId("payout");
      payouts.push({
        id,
        shopId: shop.id,
        periodStart: orders[0]!.completedAt!,
        periodEnd: now,
        sellerOrderIds: orders.map((so) => so.id),
        grossCents,
        commissionCents,
        refundsCents: 0,
        netCents: grossCents - commissionCents,
        status: "SCHEDULED",
        createdAt: now,
      });
      for (const so of orders) so.payoutId = id;
      notify(shop.ownerId, "payout.scheduled", "A new payout statement is ready", "/seller/payouts");
      audit(admin.id, "payout.generated", "PAYOUT", id, { after: { shop: shop.name, orders: orders.length } });
      created++;
    }
    refresh();
    return {
      ok: true,
      message: created ? `${created} payout statement(s) created.` : "Nothing is ready to pay out yet.",
    };
  });
}

export async function markPayoutPaidAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireAdmin();
    const input = parseInput(payoutPaidSchema, formToObject(form));
    const { payouts, shops, payoutAccounts } = mockData();
    const payout = payouts.find((p) => p.id === input.payoutId);
    if (payout?.status !== "SCHEDULED") throw new UserError("Only scheduled payouts can be marked paid.");
    const paidAt = new Date().toISOString();
    Object.assign(payout, { status: "PAID", paidAt, reference: input.reference });
    const account = payoutAccounts.find((a) => a.shopId === payout.shopId);
    if (account) account.verifiedAt ??= paidAt;
    const owner = shops.find((s) => s.id === payout.shopId)?.ownerId;
    notify(owner, "payout.paid", "Your payout has been sent to your bank", "/seller/payouts");
    audit(admin.id, "payout.paid", "PAYOUT", payout.id, { reason: `Bank reference ${input.reference}` });
    refresh();
    return { ok: true, message: "Marked as paid." };
  });
}
