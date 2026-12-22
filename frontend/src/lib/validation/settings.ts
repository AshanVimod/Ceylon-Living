import { z } from "zod";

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
