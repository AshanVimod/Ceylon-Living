import type { Metadata } from "next";
import { Suspense } from "react";
import { AreaShell, AreaSkeleton } from "@/components/layout/area-shell";
import { adminCounts } from "@/services/moderation";
import { requireRole } from "@/services/session";

export const metadata: Metadata = {
  title: { default: "Admin", template: "%s | CeyLiving admin" },
  robots: { index: false },
};

async function AdminShell({ children }: { children: React.ReactNode }) {
  // Customers and sellers are redirected; every admin action checks the role again.
  await requireRole(["ADMIN"], "/admin");
  const c = await adminCounts();
  return (
    <AreaShell
      title="Admin"
      navLabel="Admin"
      exact={["/admin"]}
      items={[
        { href: "/admin", label: "Dashboard" },
        { href: "/admin/payments", label: "Payments", count: c.paymentsToCheck + c.refundsToSend },
        { href: "/admin/orders", label: "Orders" },
        { href: "/admin/applications", label: "Applications", count: c.pendingApplications },
        { href: "/admin/sellers", label: "Sellers" },
        { href: "/admin/products", label: "Items", count: c.pendingProducts },
        { href: "/admin/categories", label: "Categories" },
        { href: "/admin/moderation", label: "Moderation", count: c.flaggedContent },
        { href: "/admin/reports", label: "Reports", count: c.openReports },
        { href: "/admin/users", label: "Users" },
        { href: "/admin/payouts", label: "Payouts", count: c.shopsToPay },
        { href: "/admin/audit-log", label: "Audit log" },
        { href: "/admin/settings", label: "Settings" },
      ]}
    >
      {children}
    </AreaShell>
  );
}

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <Suspense fallback={<AreaSkeleton />}>
      <AdminShell>{children}</AdminShell>
    </Suspense>
  );
}
