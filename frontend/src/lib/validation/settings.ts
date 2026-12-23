import { z } from "zod";
import { FEE_LIMITS } from "../config";

/** Any country's number. "077 123 4567" becomes 94771234567; an empty one turns ordering off. */
export const whatsappNumber = z
  .string()
  .trim()
  .max(30, "That number is too long.")
  .regex(/^[+\d\s().-]*$/, "Use numbers only, for example 077 123 4567 or +94 77 123 4567.")
  .transform((s) => {
    const digits = s.replace(/\D/g, "").replace(/^00/, "");
    return /^0\d{9}$/.test(digits) && !s.startsWith("+") ? `94${digits.slice(1)}` : digits;
  })
  .refine(
    (s) => s === "" || /^[1-9]\d{7,14}$/.test(s),
    "Enter the full number. For numbers outside Sri Lanka, start with + and the country code.",
  );

export const settingsSchema = z.object({ whatsappNumber });

/** A number as typed, such as "12.5" or "1,500", kept as whole hundredths. */
const hundredths = (label: string, max: number, unit: string) =>
  z
    .string({ error: `Enter ${label}.` })
    .transform((s) => s.replace(/[,\s]/g, ""))
    .refine(
      (s) => /^\d{1,9}(\.\d{1,2})?$/.test(s) && Math.round(Number(s) * 100) <= max,
      `Enter ${label} from 0 to ${(max / 100).toLocaleString("en-LK")}${unit}.`,
    )
    .transform((s) => Math.round(Number(s) * 100));

/** The commission in percent, the delivery amounts in rupees. */
export const feesSchema = z.object({
  commissionRateBps: hundredths("the commission", FEE_LIMITS.commissionRateBps, "%"),
  shippingFeeCents: hundredths("the delivery fee", FEE_LIMITS.shippingFeeCents, " rupees"),
  freeShippingFromCents: hundredths("the amount", FEE_LIMITS.freeShippingFromCents, " rupees"),
});
