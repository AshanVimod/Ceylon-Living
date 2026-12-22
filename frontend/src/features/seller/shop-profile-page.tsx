import { Suspense } from "react";
import { PageTitle } from "@/components/layout/area-shell";
import { payoutAccountLabel } from "@/lib/format";
import { findPayoutAccount, sellerContext } from "@/services/shops";
import { PayoutForm, ShopProfileForm } from "./shop-forms";

export const metadata = { title: "Shop profile" };

async function ShopProfile() {
  const { shop } = await sellerContext("/seller/shop");
  if (shop.status === "CLOSED") return <p className="text-ink-soft">This shop is closed.</p>;
  const account = await findPayoutAccount(shop.id);
  return (
    <>
      <PageTitle title="Shop profile" description="What customers see on your shop page." />
      <section className="rounded-lg border border-line bg-paper-raised p-5 sm:p-6">
        <ShopProfileForm shop={shop} />
      </section>
      <section
        id="payout"
        aria-labelledby="payout-h"
        className="mt-8 scroll-mt-40 rounded-lg border border-line bg-paper-raised p-5 sm:p-6"
      >
        <h2 id="payout-h" className="mb-1 text-2xl">
          Payout details
        </h2>
        <p className="mb-5 text-ink-soft">Earnings are paid weekly, 7 days after delivery.</p>
        <PayoutForm
          current={account && `${account.accountName}, ${payoutAccountLabel(account)}, ${account.branch} branch`}
        />
      </section>
    </>
  );
}

export default function SellerShopPage() {
  return (
    <Suspense fallback={<div className="skeleton h-96 rounded-lg" aria-busy="true" />}>
      <ShopProfile />
    </Suspense>
  );
}
