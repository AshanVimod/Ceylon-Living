import { z } from "zod";
import { id, postText, type Loose } from "./common";

const rupeesToCents = (label: string, required: boolean) =>
  z
    .string()
    .optional()
    .transform((s) => (s ?? "").replace(/[,\s]/g, ""))
    .refine((s) => !required || s !== "", `Enter ${label}.`)
    .refine(
      (s) => s === "" || (/^\d+(\.\d{1,2})?$/.test(s) && Number(s) >= 1 && Number(s) <= 100_000),
      `Enter ${label} between LKR 1 and LKR 100,000.`,
    )
    .transform((s) => (s === "" ? undefined : Math.round(Number(s) * 100)));

/** A customer's request to a maker. Contact details are refused. */
export const customRequestSchema = z.object({
  shopId: id,
  message: postText("your request", 20, 1000),
  budget: rupeesToCents("a budget", false),
});

export const voteSchema = z.object({ targetType: z.enum(["REVIEW", "QUESTION"]), targetId: id });

export type CustomRequestInput = Loose<z.infer<typeof customRequestSchema>>;
