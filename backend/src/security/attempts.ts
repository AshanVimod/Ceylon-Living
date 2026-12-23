import { createHash } from "node:crypto";
import { database, newId } from "../database/client";
import { UserError } from "../errors";
import { READS_PER_MINUTE, USE_LIMITS } from "../rules";
import { visitorAddress, visitorKey } from "./visitor-address";

// Limits on sign-in, sign-up and password reset, and on how often people do other things. The counts are in the
// database, so they hold however many copies of the site are running. Emails and network addresses are only
// kept as hashes.

const WINDOW_MS = 15 * 60_000;
/** Attempts in 15 minutes. Many people can share one address (mobile networks), so it allows more. */
export const MAX_ATTEMPTS = { email: 5, visitor: 30 };
/** Failed sign-ins before the "are you a person" check appears. */
export const FAILURES_BEFORE_CHECK = 3;

type Kind = "sign-in" | "sign-in-failed" | "sign-up" | "reset";

const keys = (kind: Kind, email: string, headers: Headers) => ({
  email: `${kind}:email:${createHash("sha256").update(email).digest("hex")}`,
  visitor: `${kind}:visitor:${visitorKey(headers)}`,
});

/** Adds one and returns the count. A single statement, so attempts at the same moment are all counted. */
async function count(key: string, now: number, windowMs = WINDOW_MS): Promise<number> {
  const rows = await database().$queryRaw<{ count: number }[]>`
    INSERT INTO rate_limits (id, key, count, last_request) VALUES (${newId("rl")}, ${key}, 1, ${now})
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN rate_limits.last_request <= ${now - windowMs} THEN 1 ELSE rate_limits.count + 1 END,
      last_request = CASE WHEN rate_limits.last_request <= ${now - windowMs} THEN ${now}
                          ELSE rate_limits.last_request END
    RETURNING count`;
  return rows[0]!.count;
}

export async function limitAttempts(kind: Kind, email: string, headers: Headers): Promise<void> {
  const key = keys(kind, email, headers);
  const now = Date.now();
  const [byEmail, byVisitor] = [await count(key.email, now), await count(key.visitor, now)];
  if (byEmail > MAX_ATTEMPTS.email || byVisitor > MAX_ATTEMPTS.visitor)
    throw new UserError("Too many attempts. Wait 15 minutes, then try again.");
}

/** Counts a failed sign-in. True when the next try needs the check. */
export async function recordFailure(email: string, headers: Headers): Promise<boolean> {
  const key = keys("sign-in-failed", email, headers);
  const now = Date.now();
  return Math.max(await count(key.email, now), await count(key.visitor, now)) >= FAILURES_BEFORE_CHECK;
}

export async function needsCheck(email: string, headers: Headers): Promise<boolean> {
  const rows = await database().rateLimit.findMany({
    where: { key: { in: Object.values(keys("sign-in-failed", email, headers)) } },
  });
  return rows.some((r) => Number(r.lastRequest) > Date.now() - WINDOW_MS && r.count >= FAILURES_BEFORE_CHECK);
}

/** Limits how often one person does something (see USE_LIMITS), and returns how often it was. `who` is their id, or
 *  their network for visitors. */
export async function limitUse(kind: keyof typeof USE_LIMITS, who: string | Headers): Promise<number> {
  const { max, windowMs } = USE_LIMITS[kind];
  const key = typeof who === "string" ? who : `visitor:${visitorKey(who)}`;
  const times = await count(`use:${kind}:${key}`, Date.now(), windowMs);
  if (times > max) throw new UserError("You’ve done this many times in a short while. Please try again later.");
  return times;
}

let minute = 0;
const reads = new Map<string, number>();

/** For addresses that only read public data. Counted in memory: asking the database would cost more than it saves. */
export function readsTooMuch(headers: Headers): boolean {
  if (!visitorAddress(headers)) return false;
  const now = Math.floor(Date.now() / 60_000);
  if (now !== minute) reads.clear();
  minute = now;
  const key = visitorKey(headers);
  const times = (reads.get(key) ?? 0) + 1;
  reads.set(key, times);
  return times > READS_PER_MINUTE;
}
