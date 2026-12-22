"use client";

import { createCustomRequestAction } from "@/services/request-actions";
import { ActionForm, FormInput, FormSelect, FormTextArea } from "@/components/forms/action-form";

/** Ask a maker for something made to order. No contact details; replies arrive in the account. */
export function CustomRequestForm({
  shops,
  defaultShopId,
}: {
  shops: { value: string; label: string }[];
  defaultShopId?: string;
}) {
  return (
    <ActionForm action={createCustomRequestAction} submitLabel="Send request" pendingLabel="Sending…" resetOnSuccess>
      <FormSelect
        label="Maker"
        name="shopId"
        options={shops}
        placeholder="Choose a maker"
        required
        defaultValue={defaultShopId ?? ""}
      />
      <FormTextArea
        label="What would you like made?"
        name="message"
        required
        maxLength={1000}
        helper="20 to 1,000 characters. Sizes, colours, names or dates, and when you need it. No phone numbers, emails or links."
      />
      <FormInput label="Budget (LKR)" name="budget" inputMode="decimal" helper="Optional" />
    </ActionForm>
  );
}
