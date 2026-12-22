import type { Metadata } from "next";
import { Suspense } from "react";
import { AreaShell } from "@/components/layout/area-shell";
import { Container } from "@/components/ui/section-heading";
import { myNotifications } from "@/services/notifications";
import { currentUser } from "@/services/session";
import { accountNavItems } from "./account-nav";
import { WishlistView } from "./wishlist-view";

export const metadata: Metadata = { title: "Wishlist", robots: { index: false } };

function WishlistBody() {
  return (
    <>
      <h1 className="text-[2.4rem] sm:text-[3rem]">Wishlist</h1>
      <p className="mt-2 mb-8 text-ink-soft">Saved on this device. Sign in to keep it across devices.</p>
      <WishlistView />
    </>
  );
}

/** Open to guests (saved in the browser); signed-in people see it inside their account. */
async function Wishlist() {
  const user = await currentUser();
  if (!user) {
    return (
      <Container className="pt-10">
        <WishlistBody />
      </Container>
    );
  }
  const { unread } = await myNotifications(user);
  return (
    <AreaShell title="My account" navLabel="Account" items={accountNavItems(unread)} exact={["/account"]}>
      <WishlistBody />
    </AreaShell>
  );
}

export default function WishlistPage() {
  return (
    <Suspense
      fallback={
        <Container className="pt-10">
          <WishlistBody />
        </Container>
      }
    >
      <Wishlist />
    </Suspense>
  );
}
