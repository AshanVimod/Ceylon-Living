import { setTimeout as wait } from "node:timers/promises";
import { config } from "./config";
import { removeExpired } from "./accounts/clean-up";
import { database } from "./database/client";
import { sendNextEmail } from "./email/outbox";
import { loadEnvFile } from "./env-file";
import { runAutomaticTasks } from "./marketplace/automatic";

// Work that shouldn't make visitors wait: sending emails, what the marketplace does by itself (cancelling unpaid
// orders, completing old ones), and clearing out expired sign-in data.
// Runs next to the website (`npm run dev` starts both). Several can run at once.

const EMAIL_CHECK_MS = 2_000;
const AUTOMATIC_MS = 5 * 60_000;
const CLEAN_UP_MS = 60 * 60_000;

loadEnvFile();
config(); // stops here, with a clear message, when a setting is missing

const stop = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => stop.abort());

async function repeat(everyMs: number, task: () => Promise<unknown>): Promise<void> {
  while (!stop.signal.aborted) {
    try {
      await task();
    } catch (error) {
      console.error("The worker will try again:", error instanceof Error ? error.message : error);
    }
    await wait(everyMs, undefined, { signal: stop.signal }).catch(() => undefined);
  }
}

console.log("The worker is running.");
await Promise.all([
  repeat(EMAIL_CHECK_MS, async () => {
    while (!stop.signal.aborted && (await sendNextEmail())) continue;
  }),
  repeat(AUTOMATIC_MS, async () => {
    const done = Object.entries(await runAutomaticTasks()).filter(([, count]) => count);
    if (done.length) console.log("Done by the site:", done.map(([what, count]) => `${what} ${count}`).join(", "));
  }),
  repeat(CLEAN_UP_MS, () => removeExpired()),
]);
await database().$disconnect();
