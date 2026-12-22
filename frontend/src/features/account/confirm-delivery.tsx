"use client";

import { ActionForm } from "@/components/forms/action-form";
import { confirmDeliveryAction } from "@/services/order-actions";

/** The customer confirms delivery, which unlocks reviews. */
export function ConfirmDeliveryForm({ sellerOrderId }: { sellerOrderId: string }) {
  return (
    <ActionForm action={confirmDeliveryAction} submitLabel="I received this" pendingLabel="Confirming…">
      <input type="hidden" name="sellerOrderId" value={sellerOrderId} />
    </ActionForm>
  );
}
