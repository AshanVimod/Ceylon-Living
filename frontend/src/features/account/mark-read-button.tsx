"use client";

import { ActionForm } from "@/components/forms/action-form";
import { markNotificationsReadAction } from "@/services/notification-actions";

export function MarkAllReadButton() {
  return (
    <ActionForm
      action={async () => markNotificationsReadAction()}
      submitLabel="Mark all as read"
      pendingLabel="Updating…"
      submitVariant="secondary"
    />
  );
}
