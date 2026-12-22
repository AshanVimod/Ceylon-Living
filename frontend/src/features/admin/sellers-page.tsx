import Link from "next/link";
import { Suspense } from "react";
import { EmptyState, PageTitle } from "@/components/layout/area-shell";
import { DataTable, FilterLinks, Td } from "@/components/ui/data-table";
import { StatusBadge } from "@/components/ui/status-badge";
import { requireRole } from "@/services/session";
import { shopOverview } from "@/services/shops";

export const metadata = { title: "Sellers" };

const FILTERS = ["ALL", "ACTIVE", "DRAFT", "SUSPENDED", "CLOSED"] as const;

async function Sellers({ searchParams }: { searchParams: PageProps<"/admin/sellers">["searchParams"] }) {
  await requireRole(["ADMIN"], "/admin/sellers");
  const { status } = await searchParams;
  const current = FILTERS.find((f) => f === status) ?? "ALL";
  const rows = (await shopOverview(["DRAFT", "PENDING_REVIEW", "ACTIVE", "REJECTED", "ARCHIVED"])).filter(
    ({ s }) => current === "ALL" || s.status === current,
  );
  return (
    <>
      <FilterLinks
        current={current}
        items={FILTERS.map((f) => ({
          value: f,
          label: f === "ALL" ? "All" : f.charAt(0) + f.slice(1).toLowerCase(),
          href: `/admin/sellers?status=${f}`,
        }))}
      />
      {rows.length ? (
        <DataTable caption="Shops" headers={["Shop", "Owner", "Status", "Items", "Rating", "Open reports"]}>
          {rows.map(({ s, rating, ownerName, reports, itemCount }) => (
            <tr key={s.id}>
              <Td>
                <Link
                  href={`/admin/sellers/${s.id}`}
                  className="font-semibold text-forest underline underline-offset-4"
                >
                  {s.name}
                </Link>
                {s.isVerified ? <span className="ml-2 text-sm text-forest">Verified</span> : null}
              </Td>
              <Td>{ownerName}</Td>
              <Td>
                <StatusBadge status={s.status} />
              </Td>
              <Td className="tabular-nums">{itemCount}</Td>
              <Td className="tabular-nums">{rating ? `${rating.average.toFixed(1)} (${rating.count})` : "None"}</Td>
              <Td className="tabular-nums">{reports}</Td>
            </tr>
          ))}
        </DataTable>
      ) : (
        <EmptyState title="No shops" text="No shops match this filter." />
      )}
    </>
  );
}

export default function AdminSellersPage(props: PageProps<"/admin/sellers">) {
  return (
    <>
      <PageTitle title="Sellers" description="Suspend, reinstate, verify or close shops. Every change is audited." />
      <Suspense fallback={<div className="skeleton h-64 rounded-lg" aria-busy="true" />}>
        <Sellers searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}
