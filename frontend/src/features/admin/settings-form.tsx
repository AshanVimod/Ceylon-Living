"use client";

import { ActionForm, FormInput } from "@/components/forms/action-form";
import { saveWhatsAppNumberAction } from "@/services/settings-actions";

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
