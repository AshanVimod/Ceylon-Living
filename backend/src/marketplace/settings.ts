import { database, transaction } from "../database/client";
import { audit } from "./messages";

// What admins can change about the whole site.

/** Where orders are sent, or an empty text when ordering is turned off. */
export async function getWhatsAppNumber(): Promise<string> {
  return (await database().siteSettings.findUnique({ where: { id: 1 } }))?.whatsappNumber ?? "";
}

export async function setWhatsAppNumber(adminId: string, whatsappNumber: string): Promise<void> {
  await transaction(async (tx) => {
    const before = (await tx.siteSettings.findUniqueOrThrow({ where: { id: 1 } })).whatsappNumber;
    if (before === whatsappNumber) return;
    await tx.siteSettings.update({ where: { id: 1 }, data: { whatsappNumber } });
    await audit(tx, adminId, "settings.whatsapp_number", "SETTINGS", "whatsappNumber", {
      before,
      after: whatsappNumber,
    });
  });
}
