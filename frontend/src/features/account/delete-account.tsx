"use client";

import { FormInput } from "@/components/forms/action-form";
import { ConfirmAction } from "@/components/forms/confirm-action";
import { deleteAccountAction } from "@/services/account-actions";

/** Deleting needs the word DELETE typed in a confirmation dialog. */
export function DeleteAccountButton() {
  return (
    <ConfirmAction
      action={deleteAccountAction}
      label="Delete my account"
      title="Delete your account?"
      description="Your name, email, phone, addresses and notifications are removed and you’re signed out. Order records stay for legal reasons, and your reviews and questions show “Former customer”. This can’t be undone."
      fields={{}}
      extra={<FormInput label="Type DELETE to confirm" name="confirm" required autoComplete="off" />}
      confirmLabel="Delete my account"
      tone="danger"
    />
  );
}
