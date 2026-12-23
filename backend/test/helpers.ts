import { createHash } from "node:crypto";
import { hashPassword, makeSignature } from "better-auth/crypto";
import { afterAll, beforeEach, vi } from "vitest";
import { addSampleMarketplace } from "../prisma/sample/marketplace";
import { sampleAddresses, samplePeople } from "../prisma/sample/people";
import type { Browser } from "../src/accounts";
import { engine } from "../src/accounts/engine";
import { connect, database } from "../src/database/client";
import { sendNextEmail, type OutgoingEmail } from "../src/email/outbox";
import { testDatabase } from "./create-database";

export const SESSION_COOKIE = "ceyliving.session_token";
export const PASSWORD = "lacquer-and-loom-42";
export const LEAKED_PASSWORD = "password12345";
/** The only answer the pretend person check accepts. */
export const PERSON = "token-from-a-person";
/** What was sent to the pretend person check. */
export const checks: URLSearchParams[] = [];

/** A browser that keeps cookies, at a network address the test can change. */
export function newBrowser(address = "203.0.113.10") {
  const cookies = new Map<string, string>();
  const browser: Browser & { cookies: Map<string, string>; address: string } = {
    cookies,
    address,
    async headers() {
      const cookie = [...cookies].map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join("; ");
      return new Headers({ "x-forwarded-for": browser.address, ...(cookie && { cookie }) });
    },
    async setCookies(list) {
      for (const { name, value, maxAge } of list)
        if (!value || maxAge === 0) cookies.delete(name);
        else cookies.set(name, value);
    },
  };
  return browser;
}
export type TestBrowser = ReturnType<typeof newBrowser>;

/** Gives the browser a session, as after signing in with two steps or with a password only. */
export async function openSession(browser: TestBrowser, userId: string, { twoStep = true } = {}) {
  const ctx = await engine().$context;
  const session = await ctx.internalAdapter.createSession(userId, false, { twoStep });
  browser.cookies.set(SESSION_COOKIE, `${session.token}.${await makeSignature(session.token, ctx.secret)}`);
  return session;
}

export async function givePassword(userId: string) {
  const { internalAdapter } = await engine().$context;
  const password = await hashPassword(PASSWORD);
  await internalAdapter.linkAccount({ userId, providerId: "credential", accountId: userId, password });
}

/** Sends the waiting emails to a list instead of a mail server. */
export async function deliverEmails(): Promise<OutgoingEmail[]> {
  const sent: OutgoingEmail[] = [];
  while (await sendNextEmail(async (email) => void sent.push(email))) continue;
  return sent;
}

export const linkIn = (email: OutgoingEmail) => email.text.match(/https?:\/\/\S+/)![0];

const STARTING_SETTINGS = {
  whatsappNumber: "",
  commissionRateBps: 1000,
  shippingFeeCents: 45000,
  freeShippingFromCents: 1500000,
};

/** Call at the top of a test file. Every test starts with the same sample data, and nothing leaves the computer. */
export function useTestDatabase({ marketplace = false } = {}) {
  const urls = testDatabase(process.env.VITEST_POOL_ID ?? "1");
  process.env.DATABASE_URL = urls.website;
  const owner = connect(urls.owner);
  let categories: Awaited<ReturnType<typeof owner.category.findMany>>;
  const restoreCategories = async () => {
    await owner.category.deleteMany();
    await owner.category.createMany({ data: categories });
  };
  beforeEach(async () => {
    await owner.$executeRaw`TRUNCATE users, verifications, rate_limits CASCADE`;
    await owner.siteSettings.update({ where: { id: 1 }, data: STARTING_SETTINGS });
    categories ??= await owner.category.findMany();
    await restoreCategories();
    await owner.user.createMany({ data: samplePeople(new Date()) });
    await owner.address.createMany({ data: sampleAddresses });
    if (marketplace) await addSampleMarketplace(owner, new Date());
    checks.length = 0;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url === "https://challenges.cloudflare.com/turnstile/v0/siteverify") {
        const body = new URLSearchParams(String(init?.body));
        checks.push(body);
        return Response.json({ success: body.get("response") === PERSON });
      }
      if (url.startsWith("https://api.pwnedpasswords.com/range/")) {
        const sha1 = createHash("sha1").update(LEAKED_PASSWORD).digest("hex").toUpperCase();
        return new Response(url.endsWith(sha1.slice(0, 5)) ? `${sha1.slice(5)}:3861493\r\n` : "");
      }
      throw new Error(`Unexpected network call in a test: ${url}`);
    });
  });
  afterAll(async () => {
    vi.unstubAllGlobals();
    // The next test file starts with the categories of the migration too.
    await owner.$executeRaw`TRUNCATE users CASCADE`;
    await restoreCategories();
    await Promise.all([owner.$disconnect(), database().$disconnect()]);
  });
}
