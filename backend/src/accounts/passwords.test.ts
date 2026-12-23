import { describe, expect, it, vi } from "vitest";
import {
  checks,
  deliverEmails,
  givePassword,
  LEAKED_PASSWORD,
  linkIn,
  newBrowser,
  openSession,
  PASSWORD,
  PERSON,
  SESSION_COOKIE,
  useTestDatabase,
  type TestBrowser,
} from "../../test/helpers";
import { LOCAL } from "../config";
import { database, transaction } from "../database/client";
import {
  changePassword,
  handleAuthRequest,
  register,
  requestPasswordReset,
  resetPassword,
  signedInPerson,
  signIn,
  signInAsSample,
  signOutEverywhere,
} from "./index";
import { SESSION } from "./engine";
import { anonymisePerson, changeRole } from "./people";

useTestDatabase();

const WRONG = "That email and password don’t match an account. Check them and try again.";
const TOO_MANY = "Too many attempts. Wait 15 minutes, then try again.";
const SITE = "http://localhost:3000";
const CUSTOMER = "anushka@example.lk";

const signUp = (browser: TestBrowser, email: string, more: { password?: string; check?: string } = {}) =>
  register(browser, { name: "Nimali Silva", email, password: PASSWORD, next: "/account", check: PERSON, ...more });
const logIn = (browser: TestBrowser, email: string, password = PASSWORD, check?: string) =>
  signIn(browser, { email, password, check });
const findUser = (email: string) => database().user.findUnique({ where: { email } });

/** Opens a link the way a browser does, keeping the cookies it sets. Returns where it leads. */
async function open(browser: TestBrowser, url: string) {
  const response = await handleAuthRequest(new Request(url, { headers: await browser.headers() }));
  for (const line of response.headers.getSetCookie()) {
    const [name, value] = line.split(";")[0]!.split("=") as [string, string];
    await browser.setCookies([{ name, value: decodeURIComponent(value) }]);
  }
  return new URL(response.headers.get("location")!, SITE);
}

async function newMember(email: string) {
  const browser = newBrowser();
  await signUp(browser, email);
  await open(browser, linkIn((await deliverEmails())[0]!));
  return browser;
}

async function resetToken(email: string) {
  const browser = newBrowser("203.0.113.77");
  await requestPasswordReset(browser, { email, check: PERSON });
  return (await open(browser, linkIn((await deliverEmails())[0]!))).searchParams.get("token")!;
}

describe("signing up", () => {
  it("emails a link, and opening it confirms the email and signs in a customer", async () => {
    const browser = newBrowser();
    await signUp(browser, "nimali@example.lk");
    expect(browser.cookies.has(SESSION_COOKIE)).toBe(false);
    const [email] = await deliverEmails();
    expect(email).toMatchObject({ to: "nimali@example.lk", subject: "Confirm your email for CeyLiving" });
    expect((await open(browser, linkIn(email!))).pathname).toBe("/account");
    expect(await signedInPerson(browser)).toMatchObject({ role: "CUSTOMER", emailVerified: true });
  });

  it("lets a confirmation link sign in only once", async () => {
    await signUp(newBrowser(), "once@example.lk");
    const link = linkIn((await deliverEmails())[0]!);
    await open(newBrowser(), link);
    const second = newBrowser();
    await open(second, link);
    expect(await signedInPerson(second)).toBeNull();
  });

  it("answers the same for an email that is already registered, and changes nothing", async () => {
    const before = await findUser(CUSTOMER);
    await expect(signUp(newBrowser(), CUSTOMER)).resolves.toBeUndefined();
    expect(await findUser(CUSTOMER)).toEqual(before);
    expect(await deliverEmails()).toEqual([]);
  });

  it("refuses a leaked password", async () => {
    await expect(signUp(newBrowser(), "leaked@example.lk", { password: LEAKED_PASSWORD })).rejects.toMatchObject({
      fieldErrors: { password: expect.stringContaining("data breach") },
    });
    expect(await findUser("leaked@example.lk")).toBeNull();
  });

  it("needs a passed person check, also when Cloudflare doesn't answer", async () => {
    for (const check of [undefined, "forged"])
      await expect(signUp(newBrowser(), "robot@example.lk", { check })).rejects.toMatchObject({
        fieldErrors: { turnstile: expect.any(String) },
      });
    expect(Object.fromEntries(checks[0]!)).toEqual({
      secret: LOCAL.TURNSTILE_SECRET_KEY,
      response: "forged",
      remoteip: "203.0.113.10",
    });
    vi.stubGlobal("fetch", async () => Promise.reject(new TypeError("fetch failed")));
    vi.spyOn(console, "error").mockImplementationOnce(() => undefined);
    await expect(signUp(newBrowser(), "robot@example.lk")).rejects.toThrow("Complete the check");
    expect(await findUser("robot@example.lk")).toBeNull();
  });
});

describe("signing in", () => {
  it("works with the right password", async () => {
    await givePassword("user_customer");
    const browser = newBrowser();
    expect(await logIn(browser, CUSTOMER)).toBe("signed-in");
    expect(await signedInPerson(browser)).toMatchObject({ id: "user_customer" });
  });

  it("gives the same answer for a wrong password and an unknown email", async () => {
    await givePassword("user_customer");
    await expect(logIn(newBrowser(), CUSTOMER, "not-the-password")).rejects.toThrow(WRONG);
    await expect(logIn(newBrowser(), "nobody@example.lk")).rejects.toThrow(WRONG);
  });

  it("starts no session before the email is confirmed, and sends a new link", async () => {
    const browser = newBrowser();
    await signUp(browser, "waiting@example.lk");
    await deliverEmails();
    await expect(logIn(browser, "waiting@example.lk")).rejects.toThrow("Confirm your email first");
    expect(browser.cookies.size).toBe(0);
    expect(await deliverEmails()).toHaveLength(1);
  });

  it("asks for the person check after 3 failures, even with the right password", async () => {
    await givePassword("user_customer");
    for (const last of [false, false, true]) {
      const error = await logIn(newBrowser(), CUSTOMER, "wrong-password").catch((e) => e);
      expect(Boolean(error.fieldErrors?.turnstile)).toBe(last);
    }
    await expect(logIn(newBrowser(), CUSTOMER)).rejects.toThrow("Complete the check");
    expect(await logIn(newBrowser(), CUSTOMER, PASSWORD, PERSON)).toBe("signed-in");
  });

  it("allows 5 tries per email in 15 minutes, from any address", async () => {
    for (let i = 0; i < 5; i++)
      await expect(logIn(newBrowser(`198.51.100.${i}`), CUSTOMER, "guess-guess", PERSON)).rejects.toThrow(WRONG);
    await expect(logIn(newBrowser("198.51.100.9"), CUSTOMER, "guess-guess", PERSON)).rejects.toThrow(TOO_MANY);
  });

  it("allows 30 tries per visitor, whatever they claim to be their address", async () => {
    const tries = [];
    for (let i = 0; i < 31; i++)
      tries.push(await logIn(newBrowser(`10.0.0.${i}, 198.51.100.7`), `p${i}@example.lk`).catch((e) => e.message));
    expect(tries.filter((m) => m === TOO_MANY)).toHaveLength(1);
    expect(tries.at(-1)).toBe(TOO_MANY);
  });

  it("stores neither emails nor addresses with the attempts", async () => {
    await logIn(newBrowser(), CUSTOMER, "wrong-password").catch(() => undefined);
    const keys = (await database().rateLimit.findMany()).map((r) => r.key).join();
    expect(keys).toContain("sign-in:email:");
    expect(keys).not.toMatch(/anushka|203\.0/);
  });
});

describe("passwords", () => {
  it("are reset with a link that works once, which ends every session", async () => {
    const elsewhere = newBrowser();
    await openSession(elsewhere, "user_customer");
    const token = await resetToken(CUSTOMER);
    await resetPassword({ token, password: PASSWORD });
    expect(await signedInPerson(elsewhere)).toBeNull();
    expect(await logIn(newBrowser(), CUSTOMER)).toBe("signed-in");
    await expect(resetPassword({ token, password: "another-password" })).rejects.toThrow("already used");
  });

  it("can't be reset with a link older than an hour", async () => {
    const token = await resetToken(CUSTOMER);
    await database().verification.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    await expect(resetPassword({ token, password: PASSWORD })).rejects.toThrow("expired");
  });

  it("send no email for an unknown address, and say nothing about it", async () => {
    await expect(
      requestPasswordReset(newBrowser(), { email: "nobody@example.lk", check: PERSON }),
    ).resolves.toBeUndefined();
    expect(await deliverEmails()).toEqual([]);
  });

  it("are changed only with the current one, and other devices are signed out", async () => {
    const browser = await newMember("change@example.lk");
    const other = newBrowser();
    await openSession(other, (await signedInPerson(browser))!.id);
    await expect(changePassword(browser, { current: "wrong", password: "a-new-password-1" })).rejects.toMatchObject({
      fieldErrors: { currentPassword: expect.any(String) },
    });
    await changePassword(browser, { current: PASSWORD, password: "a-new-password-1" });
    expect(await signedInPerson(browser)).not.toBeNull();
    expect(await signedInPerson(other)).toBeNull();
  });
});

describe("sessions", () => {
  const hours = (n: number) => new Date(Date.now() - n * 3_600_000);
  const DAYS = 24;

  it.each([
    ["user_customer", { createdAt: hours(31 * DAYS) }, false],
    ["user_customer", { createdAt: hours(13), updatedAt: hours(3) }, true],
    ["user_admin", { createdAt: hours(11) }, true],
    ["user_admin", { createdAt: hours(12.1) }, false],
    ["user_admin", { updatedAt: hours(1.5) }, true],
    ["user_admin", { updatedAt: hours(2.1) }, false],
  ])("of %s with %o: still open is %s", async (userId, times, open) => {
    const browser = newBrowser();
    const { id } = await openSession(browser, userId);
    await database().session.update({ where: { id }, data: times });
    expect(Boolean(await signedInPerson(browser))).toBe(open);
    expect(await database().session.count({ where: { id } })).toBe(open ? 1 : 0);
  });

  it("are extended while in use", async () => {
    const browser = newBrowser();
    const { id } = await openSession(browser, "user_customer");
    const updatedAt = hours(1);
    const expiresAt = new Date(updatedAt.getTime() + SESSION.idle * 1000);
    await database().session.update({ where: { id }, data: { updatedAt, expiresAt } });
    await signedInPerson(browser);
    const after = await database().session.findUniqueOrThrow({ where: { id } });
    expect(after.expiresAt.getTime()).toBeGreaterThan(expiresAt.getTime());
    expect(after.updatedAt.getTime()).toBeGreaterThan(updatedAt.getTime());
    expect(after.ipAddress).toBeNull();
  });

  it("end on every device with sign out everywhere, and when a role changes", async () => {
    const [here, there] = [newBrowser(), newBrowser()];
    for (const b of [here, there]) await openSession(b, "user_customer");
    await signOutEverywhere(here);
    for (const b of [here, there]) expect(await signedInPerson(b)).toBeNull();

    const role = (from: "CUSTOMER", to: "SELLER" | "ADMIN") =>
      transaction((tx) => changeRole("user_customer", from, to, tx));
    await openSession(here, "user_customer");
    expect(await role("CUSTOMER", "SELLER")).toBe(true);
    expect(await signedInPerson(here)).toBeNull();
    expect(await role("CUSTOMER", "ADMIN")).toBe(false);
  });

  it("can't be forged", async () => {
    const [real, forged] = [newBrowser(), newBrowser()];
    await openSession(real, "user_admin");
    const token = real.cookies.get(SESSION_COOKIE)!.split(".")[0];
    forged.cookies.set(SESSION_COOKIE, `${token}.bm90LXRoZS1zaWduYXR1cmU=`);
    expect(await signedInPerson(forged)).toBeNull();
  });

  it("can never be opened again for a deleted account", async () => {
    const browser = await newMember("leaving@example.lk");
    const { id } = (await signedInPerson(browser))!;
    await transaction((tx) => anonymisePerson(id, tx));
    expect(await signedInPerson(browser)).toBeNull();
    expect(JSON.stringify(await database().user.findUnique({ where: { id } }))).not.toContain("leaving");
    await expect(logIn(browser, "leaving@example.lk")).rejects.toThrow(WRONG);
    await expect(openSession(browser, id)).rejects.toThrow();
  });
});

describe("addresses open to browsers", () => {
  const call = (path: string, init: RequestInit = {}) =>
    handleAuthRequest(new Request(`${SITE}/api/auth${path}`, init));
  const post = (path: string, headers: Record<string, string> = { origin: SITE }) =>
    call(path, {
      method: "POST",
      headers: { "content-type": "application/json", "content-length": "2", ...headers },
      body: "{}",
    });

  it.each([
    "/sign-up/email",
    "/sign-in/email",
    "/request-password-reset",
    "/reset-password",
    "/update-user",
    "/change-email",
    "/delete-user",
    "/two-factor/disable",
    "/two-factor/verify-totp",
    "/passkey/delete-passkey",
    "/sample/sign-in",
    "/passkey/verify-registration/../../sign-in/email",
    "//sign-in/email",
  ])("don't include %s", async (path) => {
    expect((await post(path)).status).toBe(404);
  });

  it("don't include reading the session", async () => {
    for (const path of ["/get-session", "/list-sessions", "/ok"]) expect((await call(path)).status).toBe(404);
  });

  it("take posts only from our own site, and small ones", async () => {
    const path = "/passkey/verify-authentication";
    for (const origin of [undefined, "null", "https://evil.example", "http://localhost:3001"])
      expect((await post(path, origin ? { origin } : {})).status).toBe(403);
    expect((await post(path, { origin: SITE, "content-length": "200000" })).status).toBe(413);
    expect((await call("/passkey/generate-authenticate-options")).status).toBe(200);
    expect((await call("/passkey/generate-register-options")).status).toBe(401);
  });

  it("never send people to another site", async () => {
    await signUp(newBrowser(), "redirect@example.lk");
    const link = new URL(linkIn((await deliverEmails())[0]!));
    for (const target of ["https://evil.example/", "//evil.example", "/\\evil.example", "javascript:alert(1)"]) {
      link.searchParams.set("callbackURL", target);
      const response = await call(link.pathname.replace("/api/auth", "") + link.search);
      expect([response.status, response.headers.get("location")]).toEqual([400, null]);
    }
  });
});

describe("sample people", () => {
  it("can be chosen in development, never on a published site", async () => {
    const browser = newBrowser();
    expect(await signInAsSample(browser, "user_seller")).toBe(true);
    expect(await signedInPerson(browser)).toMatchObject({ id: "user_seller" });
    vi.stubEnv("NODE_ENV", "production");
    try {
      expect(await signInAsSample(newBrowser(), "user_admin")).toBe(false);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
