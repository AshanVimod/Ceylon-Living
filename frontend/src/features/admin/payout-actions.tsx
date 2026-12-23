"use client";

import { useActionState, useState } from "react";
import { ActionForm, FormInput } from "@/components/forms/action-form";
import { ConfirmAction } from "@/components/forms/confirm-action";
import { generatePayoutsAction, markPayoutPaidAction, showBankDetailsAction } from "@/services/payout-actions";

/** Makes this week's payout statements. */
export function GeneratePayoutsButton() {
  return (
    <ActionForm
      action={async () => generatePayoutsAction()}
      submitLabel="Create this week’s statements"
      pendingLabel="Creating…"
    />
  );
}

/** Fetches the full bank details only when an admin presses it. Nothing of them is on the page before. */
export function BankDetailsButton({ payoutId }: { payoutId: string }) {
  const [state, show, pending] = useActionState(showBankDetailsAction, null);
  const [hidden, setHidden] = useState(false);
  const details = state?.ok && "details" in state && !hidden ? state.details : undefined;
  if (details)
    return (
      <div role="status" className="rounded-md bg-sage p-3 text-sm">
        <p className="font-semibold">{details.accountName}</p>
        <p>
          {details.bankName}, {details.branch}
        </p>
        <p className="font-mono text-base select-all">{details.accountNumber}</p>
        <button type="button" onClick={() => setHidden(true)} className="mt-1 font-semibold underline">
          Hide
        </button>
      </div>
    );
  return (
    <form action={show} onSubmit={() => setHidden(false)}>
      <input type="hidden" name="payoutId" value={payoutId} />
      <button
        type="submit"
        disabled={pending}
        className="inline-flex h-11 items-center rounded-full border border-ink/25 px-5 text-sm font-semibold whitespace-nowrap hover:border-ink disabled:opacity-60"
      >
        {pending ? "Opening…" : "Bank details"}
      </button>
      {state && !state.ok ? (
        <p role="alert" className="mt-1 text-sm text-lacquer">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}

export function MarkPaidButton({ payoutId, shopName }: { payoutId: string; shopName: string }) {
  return (
    <ConfirmAction
      action={markPayoutPaidAction}
      label="Mark paid"
      title={`Record the transfer to ${shopName}`}
      description="Only after the bank transfer has gone through. The seller is told, and the reference is kept in the audit log."
      fields={{ payoutId }}
      extra={<FormInput label="Bank reference" name="reference" required maxLength={40} />}
      confirmLabel="Mark as paid"
      tone="secondary"
    />
  );
}
