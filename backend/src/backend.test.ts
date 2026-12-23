import { describe, expect, it, vi } from "vitest";
import { useTestDatabase } from "../test/helpers";
import { addAddress, addressesOf, deleteAddress, listPeople } from "./accounts";
import { removeExpired } from "./accounts/clean-up";
import { restrictPosting } from "./accounts/people";
import { LOCAL, readConfig } from "./config";
import { database } from "./database/client";
import { queueEmail, sendNextEmail } from "./email/outbox";
import { renderEmail } from "./email/templates";
import { normalAddress, visitorAddress, visitorStandIn } from "./security/visitor-address";

useTestDatabase();

describe("settings", () => {
  const own = {
    NODE_ENV: "production",
    SITE_URL: "https://ceyliving.example",
    DATABASE_URL: "postgresql://ceyliving_app:other@db.example/ceyliving",
    AUTH_SECRET: "a".repeat(40),
    VISITOR_HASH_KEY: "b".repeat(40),
    TURNSTILE_SITE_KEY: "site-key",
    TURNSTILE_SECRET_KEY: "secret-key",
    SMTP_URL: "smtps://mail.example",
    EMAIL_FROM: "CeyLiving <hello@ceyliving.lk>",
  };

  it("need nothing on this computer, and everything on a published site", () => {
    expect(readConfig({ NODE_ENV: "development" }).SITE_URL).toBe("http://localhost:3000");
    expect(() => readConfig({ NODE_ENV: "production" })).toThrow(/AUTH_SECRET/);
    expect(readConfig(own).SITE_URL).toBe("https://ceyliving.example");
  });

  it("refuse local values, short secrets and http on a published site", () => {
    expect(() => readConfig({ ...own, AUTH_SECRET: LOCAL.AUTH_SECRET })).toThrow(/your own values.*AUTH_SECRET/);
    expect(() => readConfig({ ...own, TURNSTILE_SECRET_KEY: LOCAL.TURNSTILE_SECRET_KEY })).toThrow(/TURNSTILE/);
    expect(() => readConfig({ ...own, AUTH_SECRET: "short" })).toThrow(/32 characters/);
    expect(() => readConfig({ ...own, SITE_URL: "http://ceyliving.example" })).toThrow(/https/);
  });
});

describe("a visitor's address", () => {
  const from = (value: string) => new Headers({ "x-forwarded-for": value });

  it("is the one our own proxy saw, not what the visitor wrote", () => {
    expect(visitorAddress(from("1.1.1.1, 203.0.113.5"), 1)).toBe("203.0.113.5");
    expect(visitorAddress(from("1.1.1.1, 203.0.113.5, 10.0.0.1"), 2)).toBe("203.0.113.5");
    expect(visitorAddress(from("203.0.113.5"), 2)).toBeNull();
    expect(visitorAddress(new Headers(), 1)).toBeNull();
  });

  it("is read with a port, and as one network for IPv6", () => {
    expect(normalAddress("203.0.113.5:4711")).toBe("203.0.113.5");
    expect(normalAddress("::ffff:203.0.113.5")).toBe("203.0.113.5");
    expect(normalAddress("2001:db8:1:2:3:4:5:6")).toBe(normalAddress("[2001:db8:1:2::9]:443"));
    expect(normalAddress("2001:db8:1:2::1")).not.toBe(normalAddress("2001:db8:1:3::1"));
    expect(normalAddress("not an address")).toBeNull();
  });

  it("is hidden from Better Auth", () => {
    expect(visitorStandIn(from("203.0.113.5"))).toMatch(/^fd[0-9a-f]{2}(:[0-9a-f]{4}){3}::$/);
  });
});

describe("emails", () => {
  const url = "http://localhost:3000/x?a=1&b=2";
  const row = () => database().emailDelivery.findFirstOrThrow();

  it("are sent once, and their link is then forgotten", async () => {
    await queueEmail("auth.reset", "user_customer", { url });
    const send = vi.fn(async () => undefined);
    const results = await Promise.all([sendNextEmail(send), sendNextEmail(send)]);
    expect(results.sort()).toEqual([false, true]);
    expect(send).toHaveBeenCalledOnce();
    expect(await row()).toMatchObject({ status: "SENT", data: null });
  });

  it("are tried again later, and given up on in the end", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await queueEmail("auth.reset", "user_customer", { url });
    const down = async () => Promise.reject(Object.assign(new Error("down"), { code: "ECONNECTION" }));
    expect(await sendNextEmail(down)).toBe(true);
    expect(await row()).toMatchObject({ status: "QUEUED", lastError: "smtp_ECONNECTION" });
    expect(await sendNextEmail(down)).toBe(false); // not before its next time
    for (let hour = 1; hour < 9; hour++) await sendNextEmail(down, new Date(Date.now() + hour * 3_600_000));
    expect(await row()).toMatchObject({ status: "FAILED", attempts: 6, data: null });
    vi.restoreAllMocks();
  });

  it("escape what is put into them", () => {
    const { html } = renderEmail("auth.verify", { url: 'https://x.example/"><script>' });
    expect(html).not.toContain("<script>");
  });
});

describe("the database", () => {
  it("lets the website's user change rows, but not tables or the migration list", async () => {
    await expect(database().$executeRaw`ALTER TABLE users ADD COLUMN x text`).rejects.toThrow();
    await expect(database().$executeRaw`DROP TABLE users`).rejects.toThrow();
    await expect(database().$queryRaw`SELECT * FROM _prisma_migrations`).rejects.toThrow();
  });

  it("keeps at most 5 addresses each, and only their owner can delete one", async () => {
    const [home] = await addressesOf("user_customer");
    await expect(deleteAddress("user_applicant", home!.id)).rejects.toThrow("couldn’t find");
    const input = { ...home!, id: undefined, userId: undefined };
    for (let i = 0; i < 4; i++) await addAddress("user_customer", input);
    await expect(addAddress("user_customer", input)).rejects.toThrow("up to 5");
    await deleteAddress("user_customer", home!.id);
    expect(await addressesOf("user_customer")).toHaveLength(4);
  });

  it("keeps and lifts posting limits", async () => {
    const muted = async () => (await listPeople()).find((p) => p.id === "user_muted")!;
    expect((await muted()).postingRestriction).toBe("MUTED");
    await restrictPosting("user_muted", { postingRestriction: "NONE" });
    expect(await muted()).toMatchObject({ postingRestriction: "NONE", mutedUntil: undefined });
  });

  it("is cleared of expired sign-in data", async () => {
    const old = new Date(Date.now() - 1000);
    const verification = { id: "v", identifier: "x", value: "x" };
    await database().verification.create({ data: { ...verification, expiresAt: old } });
    await database().rateLimit.create({ data: { id: "r", key: "old", count: 1, lastRequest: 1n } });
    await database().rateLimit.create({ data: { id: "s", key: "new", count: 1, lastRequest: BigInt(Date.now()) } });
    await removeExpired();
    expect(await database().verification.count()).toBe(0);
    expect((await database().rateLimit.findMany()).map((r) => r.key)).toEqual(["new"]);
  });
});
