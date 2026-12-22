# WhatsApp orders

Customers order on the site, then pay by bank transfer and send the slip on WhatsApp. An admin checks each payment by
hand. Status: planned.

## Steps

```mermaid
sequenceDiagram
  actor Customer
  participant Site
  participant WhatsApp
  actor Admin
  actor Seller
  Customer->>Site: Buy now, then name, phone and address
  Site->>Site: Create the order: waiting for payment
  Site->>WhatsApp: Open a chat with the message already written
  Customer->>WhatsApp: Press Send
  Customer->>WhatsApp: Pay by bank transfer and send the slip
  Admin->>Admin: Check that the money reached the bank account
  Admin->>Site: Mark the payment as received
  Site->>Seller: Tell the seller to send the order
```

## The message

> Hello CeyLiving, I want to buy: Naga Raksha mask × 1. Order CM-2026-000125. Total: LKR 10,250.

It holds the order number, items and total. It never holds the customer's address.

## Rules

1. An admin can set any valid WhatsApp number and change it at any time. New orders use the new number.
2. If no number is set, "Buy now" is not offered, so no order is lost.
3. The order is created before WhatsApp opens. If the customer closes WhatsApp, they can open it again from the order.
4. A slip is not proof of payment. An order is marked as paid only after the money is in the bank account.
5. Only an admin can mark an order as paid. The site records who did it and when.
6. The seller is told to send the order only after it is marked as paid.

A website cannot send a WhatsApp message for the customer: they must press Send.

## Where the code goes

| Part                              | Place in `frontend/src/`              |
| --------------------------------- | ------------------------------------- |
| "Buy now" button                  | `features/product/`, `features/cart/` |
| Order details and "Open WhatsApp" | `features/checkout/`                  |
| Number page and slip check        | `features/admin/`                     |
| Building the WhatsApp link        | `lib/whatsapp.ts`                     |
| Reading and saving the number     | `services/`                           |

## Still to decide

- Whether card payments through PayHere stay beside WhatsApp or come back later. Suggested: WhatsApp only at first.
- How long an unpaid order is kept. Suggested: 24 hours.
- Whether admins also enter the bank details shown to customers.
