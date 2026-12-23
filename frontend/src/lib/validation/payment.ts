import { z } from "zod";
import { TEXT_LIMITS } from "../config";
import { id, reason } from "./common";

const reference = z
  .string()
  .trim()
  .min(4, "Enter the bank reference, at least 4 characters.")
  .max(40)
  .regex(/^[A-Za-z0-9/ -]+$/, "Use letters, numbers, spaces, slashes and hyphens only.");

export const paymentReceivedSchema = z.object({ orderId: id, reference });
export const cancelUnpaidSchema = z.object({
  orderId: id,
  reason: reason(TEXT_LIMITS.reasonMin, TEXT_LIMITS.reasonMax),
});
export const cancelPaidSchema = z.object({
  sellerOrderId: id,
  reason: reason(TEXT_LIMITS.reasonMin, TEXT_LIMITS.reasonMax),
  /** A ticked box sends "on"; an empty one sends nothing. */
  restock: z.literal("on").optional().transform(Boolean),
});
export const refundSchema = z.object({ sellerOrderId: id, reference });
