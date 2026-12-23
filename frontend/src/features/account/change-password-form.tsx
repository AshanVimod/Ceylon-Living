"use client";

import { ActionForm, FormInput } from "@/components/forms/action-form";
import { changePasswordAction } from "@/services/security-actions";

export function ChangePasswordForm() {
  return (
    <ActionForm action={changePasswordAction} submitLabel="Change password" pendingLabel="Saving…" resetOnSuccess>
      <FormInput
        label="Current password"
        name="currentPassword"
        type="password"
        autoComplete="current-password"
        required
      />
      <FormInput
        label="New password"
        name="password"
        type="password"
        autoComplete="new-password"
        minLength={10}
        maxLength={128}
        required
        helper="At least 10 characters. Your other devices are signed out."
      />
    </ActionForm>
  );
}
