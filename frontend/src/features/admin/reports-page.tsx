import Link from "next/link";
import { Suspense } from "react";
import { EmptyState, PageTitle } from "@/components/layout/area-shell";
import { FilterLinks } from "@/components/ui/data-table";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDate } from "@/lib/format";
import { listReports } from "@/services/moderation";
import { requireRole } from "@/services/session";
import { ReportResolution } from "./user-actions";

export const metadata = { title: "Reports" };

const FILTERS = ["OPEN", "RESOLVED", "DISMISSED"] as const;

async function Reports({ searchParams }: { searchParams: PageProps<"/admin/reports">["searchParams"] }) {
  await requireRole(["ADMIN"], "/admin/reports");
  const { status } = await searchParams;
  const current = FILTERS.find((f) => f === status) ?? "OPEN";
  const reports = await listReports(current);
  return (
    <>
      <FilterLinks
        current={current}
        items={FILTERS.map((f) => ({
          value: f,
          label: f.charAt(0) + f.slice(1).toLowerCase(),
          href: `/admin/reports?status=${f}`,
        }))}
      />
      {reports.length ? (
        <ul className="space-y-4">
          {reports.map((r) => {
            const { about } = r;
            return (
              <li key={r.id} className="rounded-lg border border-line bg-paper-raised p-5">
                <p className="flex flex-wrap items-center gap-3">
                  <span className="font-semibold">{r.reason}</span>
                  <StatusBadge status={r.status} />
                </p>
                <p className="mt-2 [overflow-wrap:anywhere]">
                  {about.href ? (
                    <Link href={about.href} className="text-forest underline underline-offset-4">
                      {about.text}
                    </Link>
                  ) : (
                    about.text
                  )}
                </p>
                {r.details ? <p className="mt-2 text-ink-soft [overflow-wrap:anywhere]">“{r.details}”</p> : null}
                <p className="mt-2 text-sm text-ink-soft">
                  Reported by {r.reporterName}, {formatDate(r.createdAt)}
                  {r.resolution ? `. Outcome: ${r.resolution}` : ""}
                </p>
                {r.status === "OPEN" ? (
                  <div className="mt-4">
                    <ReportResolution reportId={r.id} />
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState title="No reports" text="Reports from customers appear here." />
      )}
    </>
  );
}

export default function ReportsPage(props: PageProps<"/admin/reports">) {
  return (
    <>
      <PageTitle title="Reports" description="Reports on items, shops, reviews, questions and answers." />
      <Suspense fallback={<div className="skeleton h-64 rounded-lg" aria-busy="true" />}>
        <Reports searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}
