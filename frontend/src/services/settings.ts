import "server-only";
import * as marketplace from "@ceyliving/backend/marketplace";
import { cacheLife, cacheTag } from "next/cache";

export const SETTINGS_TAG = "settings";

/** Where orders are sent, or an empty string when ordering is turned off. */
export async function getWhatsAppNumber(): Promise<string> {
  "use cache";
  cacheLife("minutes");
  cacheTag(SETTINGS_TAG);
  return marketplace.getWhatsAppNumber();
}
