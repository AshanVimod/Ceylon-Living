// @vitest-environment node
import { expect, it, vi } from "vitest";
import { findPlacedOrder } from "./orders";

const placed = vi.hoisted(() => ({
  order: {
    orderNumber: "CM-2026-000200",
    paymentStatus: "PENDING",
    totalCents: 1895000,
    shippingAddress: { recipientName: "Test Buyer", line1: "1 Secret Lane", phone: "0771234567" },
  },
  shops: [{ items: [{ productTitle: "Naga Raksha mask", option: "Large, 48 cm", quantity: 1 }] }],
}));
vi.mock("@ceyliving/backend/marketplace", () => ({
  findPlacedOrder: async () => placed,
  getWhatsAppNumber: async () => "94000000000",
}));

it("writes the WhatsApp message without the customer's name, address or phone", async () => {
  const url = new URL((await findPlacedOrder("order_1"))!.whatsappUrl!);
  expect(url.origin + url.pathname).toBe("https://wa.me/94000000000");
  const message = url.searchParams.get("text")!;
  expect(message).toContain("Naga Raksha mask (Large, 48 cm) × 1");
  expect(message).toContain("CM-2026-000200");
  expect(message).not.toMatch(/Secret Lane|0771234567|Test Buyer/);
});

it("gives no WhatsApp link once the order is paid or cancelled", async () => {
  placed.order.paymentStatus = "EXPIRED";
  expect((await findPlacedOrder("order_1"))!.whatsappUrl).toBeFalsy();
});
