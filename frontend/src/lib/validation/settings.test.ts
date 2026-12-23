import { describe, expect, it } from "vitest";
import { feesSchema, whatsappNumber } from "./settings";

describe("the WhatsApp number", () => {
  it.each([
    ["077 123 4567", "94771234567"],
    ["+94 77 123 4567", "94771234567"],
    ["0094771234567", "94771234567"],
    ["+44 20 7946 0958", "442079460958"],
    ["", ""],
  ])("reads %s", (typed, saved) => expect(whatsappNumber.parse(typed)).toBe(saved));

  it.each(["12345", "call me", "+0771234567", "+1234567890123456"])("refuses %s", (typed) =>
    expect(whatsappNumber.safeParse(typed).success).toBe(false),
  );
});

describe("the fees", () => {
  const typed = { commissionRateBps: "12.5", shippingFeeCents: "1,450", freeShippingFromCents: "15000" };

  it("are read as typed, in percent and rupees", () =>
    expect(feesSchema.parse(typed)).toEqual({
      commissionRateBps: 1250,
      shippingFeeCents: 145_000,
      freeShippingFromCents: 1_500_000,
    }));

  it.each(["", "-1", "51", "ten", "1e1", "10.555"])("refuse a commission of “%s”", (commissionRateBps) =>
    expect(feesSchema.safeParse({ ...typed, commissionRateBps }).success).toBe(false),
  );
});
