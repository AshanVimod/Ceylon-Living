"use client";

import { ActionForm, FormInput } from "@/components/forms/action-form";
import type { Fees } from "@/lib/config";
import { saveFeesAction, saveWhatsAppNumberAction } from "@/services/settings-actions";

export function WhatsAppNumberForm({ current }: { current: string }) {
  return (
    <ActionForm action={saveWhatsAppNumberAction} submitLabel="Save number" pendingLabel="Saving…">
      <FormInput
        label="WhatsApp number"
        name="whatsappNumber"
        type="tel"
        inputMode="tel"
        autoComplete="off"
        maxLength={30}
        defaultValue={current ? `+${current}` : ""}
        helper="For example 077 123 4567. For another country, start with + and its code. Leave it empty to stop taking orders."
      />
    </ActionForm>
  );
}

export function FeesForm({ current }: { current: Fees }) {
  return (
    <ActionForm action={saveFeesAction} submitLabel="Save fees" pendingLabel="Saving…">
      <FormInput
        label="Commission (%)"
        name="commissionRateBps"
        required
        inputMode="decimal"
        autoComplete="off"
        maxLength={6}
        defaultValue={current.commissionRateBps / 100}
        helper="CeyLiving’s share of the item price. Sellers get a message when it changes."
      />
      <FormInput
        label="Delivery fee per shop (LKR)"
        name="shippingFeeCents"
        required
        inputMode="decimal"
        autoComplete="off"
        maxLength={12}
        defaultValue={current.shippingFeeCents / 100}
        helper="Customers pay it once for each shop they order from. It goes to the maker in full."
      />
      <FormInput
        label="Free delivery from (LKR)"
        name="freeShippingFromCents"
        required
        inputMode="decimal"
        autoComplete="off"
        maxLength={12}
        defaultValue={current.freeShippingFromCents / 100}
        helper="Delivery is free when the items from one shop cost at least this much."
      />
    </ActionForm>
  );
}
