import { database } from "../database/client";

const DAY = 86_400_000;

/** Deletes what is no longer of use: ended sessions, old email links, attempt counts, and records of old emails. */
export async function removeExpired(now = new Date()): Promise<void> {
  const db = database();
  const before = (ms: number) => new Date(now.getTime() - ms);
  await db.session.deleteMany({ where: { expiresAt: { lt: now } } });
  await db.verification.deleteMany({ where: { expiresAt: { lt: now } } });
  await db.rateLimit.deleteMany({ where: { lastRequest: { lt: BigInt(before(DAY / 24).getTime()) } } });
  await db.emailDelivery.deleteMany({
    where: { status: { not: "QUEUED" }, createdAt: { lt: before(180 * DAY) } },
  });
}
