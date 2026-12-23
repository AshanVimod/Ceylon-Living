import "server-only";
import * as marketplace from "@ceyliving/backend/marketplace";
import { orderMessage, whatsappLink } from "@/lib/whatsapp";
import { getWhatsAppNumber } from "./settings";

export {
  canCancelPaid,
  customerOrder,
  findOrderForAdmin,
  ordersOfCustomer,
  ordersOfShop,
  searchOrders,
} from "@ceyliving/backend/marketplace";

/** An order by its private id, with the WhatsApp link that sends it. No link when ordering is turned off or paid. */
export async function findPlacedOrder(orderId: string) {
  const placed = await marketplace.findPlacedOrder(orderId);
  if (!placed) return undefined;
  const number = placed.order.paymentStatus === "PENDING" ? await getWhatsAppNumber() : "";
  const items = placed.shops
    .flatMap((s) => s.items)
    .map((i) => ({ title: i.productTitle, option: i.option, quantity: i.quantity }));
  return { ...placed, whatsappUrl: number && whatsappLink(number, orderMessage({ ...placed.order, items })) };
}
