import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { describe, expect, it } from "vitest";
import { givePassword, newBrowser, openSession, PASSWORD, useTestDatabase, type TestBrowser } from "../../test/helpers";
import { database } from "../database/client";
import { engine } from "./engine";
import {
  confirmAppSetup,
  finishSignIn,
  handleAuthRequest,
  newRecoveryCodes,
  removePasskey,
  signedInPerson,
  signIn,
  startAppSetup,
  turnOffApp,
  twoStepStatus,
} from "./index";

useTestDatabase();

const SELLER = "user_seller";
const email = "ruwan@example.lk";
const codeFor = (key: string) => createOTP(new TextDecoder().decode(base32.decode(key.replace(/\s/g, "")))).totp();

/** A seller signed in with a password only, who then adds an app. */
async function sellerWithApp(userId = SELLER) {
  await givePassword(userId);
  const browser = newBrowser();
  await openSession(browser, userId, { twoStep: false });
  const setup = await startAppSetup(browser, PASSWORD);
  await confirmAppSetup(browser, await codeFor(setup.key));
  return { browser, ...setup };
}

async function afterPassword(): Promise<TestBrowser> {
  // The limit on sign-ins has its own tests.
  await database().rateLimit.deleteMany();
  const browser = newBrowser();
  expect(await signIn(browser, { email, password: PASSWORD, check: undefined })).toBe("code-needed");
  expect(await signedInPerson(browser)).toBeNull();
  return browser;
}

describe("sellers and admins", () => {
  it("are marked until they use two steps; customers never are", async () => {
    for (const [id, twoStep, expected] of [
      [SELLER, false, true],
      ["user_admin", false, true],
      [SELLER, true, undefined],
      ["user_customer", false, undefined],
    ] as const) {
      const browser = newBrowser();
      await openSession(browser, id, { twoStep });
      expect((await signedInPerson(browser))?.needsTwoStep).toBe(expected);
    }
  });

  it("can't turn it off; customers can", async () => {
    const seller = await sellerWithApp();
    await expect(turnOffApp(seller.browser, PASSWORD)).rejects.toThrow("can’t turn two-step");
    const customer = await sellerWithApp("user_customer");
    await turnOffApp(customer.browser, PASSWORD);
    expect((await twoStepStatus("user_customer")).appEnabled).toBe(false);
    expect(await signedInPerson(customer.browser)).not.toBeNull();
  });
});

describe("an authenticator app", () => {
  it("is on only after its first code, which signs out other devices", async () => {
    await givePassword(SELLER);
    const [browser, other] = [newBrowser(), newBrowser()];
    for (const b of [browser, other]) await openSession(b, SELLER, { twoStep: false });
    await expect(startAppSetup(browser, "wrong")).rejects.toMatchObject({
      fieldErrors: { password: expect.anything() },
    });
    const { key, qrCode, recoveryCodes } = await startAppSetup(browser, PASSWORD);
    expect(qrCode).toMatch(/^data:image\/svg\+xml;utf8,/);
    expect(recoveryCodes).toHaveLength(10);
    await expect(confirmAppSetup(browser, "000000")).rejects.toMatchObject({
      fieldErrors: { code: expect.anything() },
    });
    expect((await twoStepStatus(SELLER)).appEnabled).toBe(false);

    await confirmAppSetup(browser, await codeFor(key));
    expect(await twoStepStatus(SELLER)).toMatchObject({ appEnabled: true, recoveryCodesLeft: 10, hasPassword: true });
    expect(await signedInPerson(other)).toBeNull();
    expect((await signedInPerson(browser))?.needsTwoStep).toBeUndefined();
  });

  it("is asked for after the password", async () => {
    const { key } = await sellerWithApp();
    const browser = await afterPassword();
    await expect(finishSignIn(browser, { method: "app", code: "123456" })).rejects.toThrow("didn’t work");
    expect(await signedInPerson(browser)).toBeNull();
    await finishSignIn(browser, { method: "app", code: await codeFor(key) });
    const person = await signedInPerson(browser);
    expect([person?.id, person?.needsTwoStep]).toEqual([SELLER, undefined]);
  });

  it("is useless without the password first, and allows only a few wrong codes", async () => {
    const { key } = await sellerWithApp();
    await expect(finishSignIn(newBrowser(), { method: "app", code: await codeFor(key) })).rejects.toThrow(
      "Sign in again",
    );
    const browser = await afterPassword();
    for (let i = 0; i < 6; i++) await finishSignIn(browser, { method: "app", code: "123456" }).catch(() => undefined);
    await expect(finishSignIn(browser, { method: "app", code: await codeFor(key) })).rejects.toThrow();
    expect(await signedInPerson(browser)).toBeNull();
  });

  it("can't be changed by someone who only knows the password", async () => {
    await sellerWithApp();
    const thief = newBrowser();
    await openSession(thief, SELLER, { twoStep: false });
    await expect(newRecoveryCodes(thief, PASSWORD)).rejects.toThrow("authenticator code first");
    await expect(turnOffApp(thief, PASSWORD)).rejects.toThrow("authenticator code first");
    const url = "http://localhost:3000/api/auth/passkey/generate-register-options";
    expect((await handleAuthRequest(new Request(url, { headers: await thief.headers() }))).status).toBe(403);
  });
});

describe("recovery codes", () => {
  it("are stored as hashes and work once", async () => {
    const { recoveryCodes } = await sellerWithApp();
    const { backupCodes } = await database().twoFactor.findUniqueOrThrow({ where: { userId: SELLER } });
    for (const code of recoveryCodes) expect(backupCodes).not.toContain(code);

    const [hash] = JSON.parse(backupCodes) as string[];
    await expect(finishSignIn(await afterPassword(), { method: "recovery", code: hash! })).rejects.toThrow();

    const [first, second] = recoveryCodes as [string, string];
    const browser = await afterPassword();
    await finishSignIn(browser, { method: "recovery", code: first });
    expect((await signedInPerson(browser))?.needsTwoStep).toBeUndefined();
    await expect(finishSignIn(await afterPassword(), { method: "recovery", code: first })).rejects.toThrow(
      "didn’t work",
    );
    await finishSignIn(await afterPassword(), { method: "recovery", code: second });
    expect((await twoStepStatus(SELLER)).recoveryCodesLeft).toBe(8);
  });

  it("are replaced by new ones", async () => {
    const { browser, recoveryCodes } = await sellerWithApp();
    const [fresh] = await newRecoveryCodes(browser, PASSWORD);
    await expect(
      finishSignIn(await afterPassword(), { method: "recovery", code: recoveryCodes[0]! }),
    ).rejects.toThrow();
    await finishSignIn(await afterPassword(), { method: "recovery", code: fresh! });
  });
});

describe("passkeys", () => {
  it("are removed only by their owner", async () => {
    const { adapter } = await engine().$context;
    const passkey = { userId: SELLER, publicKey: "x", credentialID: "x", counter: 0, deviceType: "x", backedUp: false };
    const { id } = await adapter.create<{ id: string }>({ model: "passkey", data: passkey });
    const [stranger, owner] = [newBrowser(), newBrowser()];
    await openSession(stranger, "user_customer");
    await openSession(owner, SELLER);
    await expect(removePasskey(stranger, id)).rejects.toThrow("couldn’t be removed");
    expect((await twoStepStatus(SELLER)).passkeys).toHaveLength(1);
    await removePasskey(owner, id);
    expect((await twoStepStatus(SELLER)).passkeys).toHaveLength(0);
  });
});
