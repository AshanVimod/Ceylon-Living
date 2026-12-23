import { Suspense } from "react";
import { PageTitle } from "@/components/layout/area-shell";
import { requireRole } from "@/services/session";
import { getFees, getWhatsAppNumber } from "@/services/settings";
import { FeesForm, WhatsAppNumberForm } from "./settings-form";

export const metadata = { title: "Settings" };

async function Settings() {
  await requireRole(["ADMIN"], "/admin/settings");
  const [number, fees] = await Promise.all([getWhatsAppNumber(), getFees()]);
  return (
    <div className="max-w-2xl space-y-8">
      <section aria-labelledby="whatsapp-h" className="rounded-lg border border-line bg-paper-raised p-5 sm:p-6">
        <h2 id="whatsapp-h" className="text-2xl">
          Orders on WhatsApp
        </h2>
        <p className="mt-1 mb-5 text-ink-soft">
          When a customer buys something, WhatsApp opens with their order written to this number.
        </p>
        {number ? (
          <p className="mb-5">
            <a
              href={`https://wa.me/${number}`}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-forest underline underline-offset-4"
            >
              Check that this number opens the right chat
            </a>
          </p>
        ) : (
          <p role="status" className="mb-5 rounded-md bg-turmeric-soft px-4 py-3">
            There is no number, so customers can’t order.
          </p>
        )}
        <WhatsAppNumberForm current={number} />
      </section>
      <section aria-labelledby="fees-h" className="rounded-lg border border-line bg-paper-raised p-5 sm:p-6">
        <h2 id="fees-h" className="text-2xl">
          Commission and delivery
        </h2>
        <p className="mt-1 mb-5 text-ink-soft">
          For orders placed from now on. Earlier orders keep the amounts they were placed with.
        </p>
        <FeesForm current={fees} />
      </section>
    </div>
  );
}

export default function AdminSettingsPage() {
  return (
    <>
      <PageTitle title="Settings" description="Every change is recorded in the audit log." />
      <Suspense fallback={<div className="skeleton h-64 rounded-lg" aria-busy="true" />}>
        <Settings />
      </Suspense>
    </>
  );
}
