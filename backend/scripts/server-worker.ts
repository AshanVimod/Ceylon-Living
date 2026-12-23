import { createServer } from "node:http";
import { setTimeout as wait } from "node:timers/promises";
import { changeRole } from "../src/accounts/people";
import { config } from "../src/config";
import { database, transaction } from "../src/database/client";
import { sendBySmtp } from "../src/email/outbox";
import { dailyBackup } from "../src/hosting/cloud-backup";
import { prepareDatabase } from "../src/hosting/prepare-database";
import { renewBankDetailsKey } from "../src/marketplace/payouts";

// The worker on a server (scripts/worker.sh). Nobody can reach it from the internet. It alone has the database
// owner's password: it brings the tables up to date, does what src/worker.ts does, and makes the daily backup.

const { DATABASE_URL } = config();
const need = (name: string) => process.env[name] || Promise.reject(new Error(`${name} is missing`));
const ownerUrl = await need("DATABASE_OWNER_URL");
const publicKey = await need("BACKUP_PUBLIC_KEY");
const storageUrl = await need("BACKUP_STORAGE_URL");
const alertEmail = await need("ALERT_EMAIL");
const firstAdmin = process.env.FIRST_ADMIN_EMAIL?.trim().toLowerCase();

// The server asks this address whether the worker still runs.
createServer((_, response) => response.end("ok")).listen(Number(process.env.PORT ?? 8080));

for (let tries = 1; ; tries++) {
  try {
    await prepareDatabase(ownerUrl, DATABASE_URL);
    break;
  } catch (error) {
    if (tries === 10) throw error;
    console.error("The database isn't ready:", error instanceof Error ? error.message : error);
    await wait(10_000);
  }
}
const renewed = await renewBankDetailsKey();
if (renewed) console.log(`Encrypted ${renewed} account numbers with the new key.`);

/** Only while the site has no admin: the person chosen in the settings, once their email is confirmed. */
async function makeFirstAdmin(): Promise<void> {
  if (!firstAdmin || (await database().user.count({ where: { role: "ADMIN" } }))) return;
  const person = await database().user.findUnique({ where: { email: firstAdmin } });
  if (person?.emailVerified && (await transaction((tx) => changeRole(person.id, "CUSTOMER", "ADMIN", tx))))
    console.log("Made the first admin.");
}

let warnedOn = "";
async function backUp(): Promise<void> {
  try {
    const name = await dailyBackup({ ownerUrl, publicKey, storageUrl });
    if (name) console.log(`Saved ${name}`);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error("No backup:", reason);
    const today = new Date().toISOString().slice(0, 10);
    if (warnedOn === today) return;
    const text = `Today's backup of CeyLiving wasn't made: ${reason}. The worker tries again every 10 minutes.`;
    const messageId = `<backup-${today}@${new URL(config().SITE_URL).hostname}>`;
    await sendBySmtp({
      to: alertEmail,
      subject: "CeyLiving: no backup today",
      text,
      html: `<p>${text}</p>`,
      messageId,
    });
    warnedOn = today;
  }
}

void (async () => {
  while (true) {
    await makeFirstAdmin().catch((error) => console.error("First admin:", error.message));
    await backUp().catch((error) => console.error("No warning email was sent:", error.message));
    await wait(10 * 60_000);
  }
})();

await import("../src/worker");
process.exit(0);
