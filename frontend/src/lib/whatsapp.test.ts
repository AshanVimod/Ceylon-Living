import { describe, expect, it } from "vitest";
import { contactMessage, whatsappLink } from "./whatsapp";

describe("contactMessage", () => {
  it("holds the name, the order and the question", () => {
    expect(contactMessage({ name: " Anushka ", order: "CM-1", message: "It cracked. " })).toBe(
      "Hello CeyLiving, this is Anushka.\nOrder: CM-1\nIt cracked.",
    );
  });
  it("leaves out an empty order number", () => {
    expect(contactMessage({ name: "Anushka", order: " ", message: "Hi" })).not.toContain("Order");
  });
});

describe("whatsappLink", () => {
  it("can’t be broken by what people type", () => {
    const url = new URL(whatsappLink("+94 77 123", "a&b=c #d\n?"));
    expect(url.pathname).toBe("/9477123");
    expect(url.searchParams.get("text")).toBe("a&b=c #d\n?");
  });
});
