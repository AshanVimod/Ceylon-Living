import { renderSVG } from "uqr";
import { database } from "../database/client";
import { UserError } from "../errors";
import { keepCookies, type Browser } from "./browser";
import { engine, errorCode, isRefusal } from "./engine";

// The second step after a password: a code from an authenticator app, or a recovery code. Passkeys are added and
// used in the browser (http.ts); here they are only listed and removed.

const WRONG_CODE = "That code didn’t work. Check it and try again.";

export interface TwoStepStatus {
  appEnabled: boolean;
  recoveryCodesLeft: number;
  hasPassword: boolean;
  passkeys: { id: string; name?: string; createdAt?: string }[];
}

export interface AppSetup {
  /** An image, as a data: address. */
  qrCode: string;
  /** The same key as text, for typing. */
  key: string;
  recoveryCodes: string[];
}

export async function twoStepStatus(userId: string): Promise<TwoStepStatus> {
  const user = await database().user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      twoFactorEnabled: true,
      twoFactor: { select: { verified: true, backupCodes: true } },
      accounts: { where: { providerId: "credential" }, select: { id: true } },
      passkeys: { select: { id: true, name: true, createdAt: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
    },
  });
  const app = user.twoFactorEnabled && user.twoFactor?.verified ? user.twoFactor : undefined;
  return {
    appEnabled: Boolean(app),
    recoveryCodesLeft: app ? (JSON.parse(app.backupCodes) as string[]).length : 0,
    hasPassword: user.accounts.length > 0,
    passkeys: user.passkeys.map((p) => ({
      id: p.id,
      name: p.name ?? undefined,
      createdAt: p.createdAt?.toISOString(),
    })),
  };
}

/** Finishes a sign-in that needs a code. Five tries per sign-in; ten wrong codes in a row lock it for 15 minutes. */
export async function finishSignIn(browser: Browser, input: { method: "app" | "recovery"; code: string }) {
  const { api } = engine();
  const request = { body: { code: input.code }, headers: await browser.headers(), returnHeaders: true as const };
  try {
    const { headers } = input.method === "app" ? await api.verifyTOTP(request) : await api.verifyBackupCode(request);
    await keepCookies(browser, headers);
  } catch (error) {
    const code = errorCode(error);
    if (code === "INVALID_CODE" || code === "INVALID_BACKUP_CODE")
      throw new UserError(WRONG_CODE, { code: WRONG_CODE });
    if (code === "ACCOUNT_TEMPORARILY_LOCKED")
      throw new UserError("Too many wrong codes. Wait 15 minutes, then sign in again.");
    if (isRefusal(error)) throw new UserError("Your sign-in took too long, or had too many tries. Sign in again.");
    throw error;
  }
}

function refused(error: unknown): never {
  if (errorCode(error) === "INVALID_PASSWORD")
    throw new UserError("Check your password.", { password: "That isn’t your password." });
  if (errorCode(error) === "TOTP_ALREADY_ENABLED") throw new UserError("An authenticator app is already set up.");
  if (isRefusal(error) && error.status === "FORBIDDEN") throw new UserError(error.message);
  throw error;
}

/** Step 1 of adding an app: a new key and recovery codes. Sign-in doesn't change until step 2. */
export async function startAppSetup(browser: Browser, password?: string): Promise<AppSetup> {
  const result = await engine()
    .api.enableTwoFactor({ body: { password: password || undefined }, headers: await browser.headers() })
    .catch(refused);
  if (!("totpURI" in result)) throw new Error("Better Auth returned no authenticator key");
  const key = new URL(result.totpURI).searchParams.get("secret") ?? "";
  return {
    qrCode: `data:image/svg+xml;utf8,${encodeURIComponent(renderSVG(result.totpURI, { border: 2 }))}`,
    key: key.match(/.{1,4}/g)?.join(" ") ?? key,
    recoveryCodes: result.backupCodes,
  };
}

/** Step 2: the first code from the app turns it on, and signs the person out on their other devices. */
export async function confirmAppSetup(browser: Browser, code: string): Promise<void> {
  try {
    const { headers } = await engine().api.verifyTOTP({
      body: { code },
      headers: await browser.headers(),
      returnHeaders: true,
    });
    await keepCookies(browser, headers);
  } catch (error) {
    if (errorCode(error) === "INVALID_CODE") throw new UserError(WRONG_CODE, { code: WRONG_CODE });
    if (errorCode(error) === "TOTP_NOT_ENABLED") throw new UserError("Start again: ask for a new QR code.");
    refused(error);
  }
}

/** Ten new recovery codes. The old ones stop working. */
export async function newRecoveryCodes(browser: Browser, password?: string): Promise<string[]> {
  const { backupCodes } = await engine()
    .api.generateBackupCodes({ body: { password: password || undefined }, headers: await browser.headers() })
    .catch(refused);
  return backupCodes;
}

/** Customers only. Sellers and admins are refused (engine.ts). */
export async function turnOffApp(browser: Browser, password?: string): Promise<void> {
  const { headers } = await engine()
    .api.disableTwoFactor({
      body: { password: password || undefined },
      headers: await browser.headers(),
      returnHeaders: true,
    })
    .catch(refused);
  await keepCookies(browser, headers);
}

/** Removes one of the person's own passkeys. */
export async function removePasskey(browser: Browser, id: string): Promise<void> {
  await engine()
    .api.deletePasskey({ body: { id }, headers: await browser.headers() })
    .catch((error: unknown) => {
      if (isRefusal(error)) throw new UserError("That passkey couldn’t be removed. Reload the page.");
      throw error;
    });
}
