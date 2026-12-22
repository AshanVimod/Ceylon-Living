"use client";

import { ConfirmAction } from "@/components/forms/confirm-action";
import { FormInput } from "@/components/forms/action-form";
import { cancelUnpaidAction, paymentReceivedAction, refundSentAction } from "@/services/payment-actions";

export function PaymentReceivedButton(props: { orderId: string; orderNumber: string; amount: string }) {
  return (
    <ConfirmAction
      action={paymentReceivedAction}
      label="Payment received"
      title={`Did ${props.amount} arrive for ${props.orderNumber}?`}
      description="Check the bank account, not only the slip: a picture of a slip can be changed. The makers are told to start as soon as you confirm."
      fields={{ orderId: props.orderId }}
      extra={
        <FormInput
          label="Bank reference"
          name="reference"
          required
          maxLength={40}
          autoComplete="off"
          helper="From your bank statement. Each one can be used once."
        />
      }
      confirmLabel="Yes, it arrived"
    />
  );
}

export function CancelUnpaidButton({ orderId, orderNumber }: { orderId: string; orderNumber: string }) {
  return (
    <ConfirmAction
      action={cancelUnpaidAction}
      label="Cancel order"
      title={`Cancel ${orderNumber}?`}
      description="Only if no money arrived. This can’t be undone. Customers with an account are told; tell the others on WhatsApp."
      fields={{ orderId }}
      reason={{ label: "Reason (shown to the customer)" }}
      confirmLabel="Cancel order"
      tone="danger"
    />
  );
}

export function RefundSentButton(props: { sellerOrderId: string; orderNumber: string; amount: string }) {
  return (
    <ConfirmAction
      action={refundSentAction}
      label="Refund sent"
      title={`Did you send back ${props.amount} for ${props.orderNumber}?`}
      description="Send the money from your bank first, then record it here."
      fields={{ sellerOrderId: props.sellerOrderId }}
      extra={<FormInput label="Bank reference" name="reference" required maxLength={40} autoComplete="off" />}
      confirmLabel="Record the refund"
      tone="secondary"
    />
  );
}
