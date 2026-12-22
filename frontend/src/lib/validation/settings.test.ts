import { describe, expect, it } from "vitest";
import { whatsappNumber } from "./settings";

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
