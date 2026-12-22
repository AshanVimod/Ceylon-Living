import type { Metadata } from "next";
import { Suspense } from "react";
import { AreaShell, AreaSkeleton } from "@/components/layout/area-shell";
import { myNotifications } from "@/services/notifications";
import { requireUser } from "@/services/session";
import { accountNavItems } from "./account-nav";

export const metadata: Metadata = { robots: { index: false } };

async function MemberShell({ children }: { children: React.ReactNode }) {
  // The layout checks the session on the server; each page checks again for its own path.
  const user = await requireUser("/account");
  const { unread } = await myNotifications(user);
  return (
    <AreaShell title="My account" navLabel="Account" items={accountNavItems(unread)} exact={["/account"]}>
      {children}
    </AreaShell>
  );
}

export default function MemberLayout({ children }: LayoutProps<"/account">) {
  return (
    <Suspense fallback={<AreaSkeleton />}>
      <MemberShell>{children}</MemberShell>
    </Suspense>
  );
}
