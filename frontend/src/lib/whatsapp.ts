import { formatLkr } from "./format";

interface OrderForMessage {
  orderNumber: string;
  totalCents: number;
  /** `option` is the chosen size or colour, when the item has more than one. */
  items: { title: string; option?: string; quantity: number }[];
}

/** The message already written when WhatsApp opens. It never holds the customer's address or phone number. */
export function orderMessage({ orderNumber, totalCents, items }: OrderForMessage): string {
  const list = items.map((i) => `- ${i.title}${i.option ? ` (${i.option})` : ""} × ${i.quantity}`);
  return [`Hello CeyLiving, I want to buy:`, ...list, `Order: ${orderNumber}`, `Total: ${formatLkr(totalCents)}`].join(
    "\n",
  );
}

/** Opens a WhatsApp chat with `number` (digits only, with the country code). The customer still presses Send. */
export function whatsappLink(number: string, message: string): string {
  return `https://wa.me/${number.replace(/\D/g, "")}?text=${encodeURIComponent(message)}`;
}
