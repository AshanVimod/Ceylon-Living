"use client";

import { ActionForm, FormInput } from "@/components/forms/action-form";
import { ConfirmAction } from "@/components/forms/confirm-action";
import { generatePayoutsAction, markPayoutPaidAction } from "@/services/payout-actions";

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
