import "server-only";
import * as marketplace from "@ceyliving/backend/marketplace";
import { cacheLife, cacheTag } from "next/cache";
import type { Fees } from "@/lib/config";

export const SETTINGS_TAG = "settings";

/** Where orders are sent, or an empty string when ordering is turned off. */
export async function getWhatsAppNumber(): Promise<string> {
  "use cache";
  cacheLife("minutes");
  cacheTag(SETTINGS_TAG);
  return marketplace.getWhatsAppNumber();
}

/** The commission and delivery fee of new orders. */
export async function getFees(): Promise<Fees> {
  "use cache";
  cacheLife("minutes");
  cacheTag(SETTINGS_TAG);
  return marketplace.getFees();
}
