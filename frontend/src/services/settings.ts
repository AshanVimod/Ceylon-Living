import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { mockData } from "@/mocks/db";

export const SETTINGS_TAG = "settings";

/** Where orders are sent, or an empty string when ordering is turned off. */
export async function getWhatsAppNumber(): Promise<string> {
  "use cache";
  cacheLife("hours");
  cacheTag(SETTINGS_TAG);
  return mockData().settings.whatsappNumber;
}
