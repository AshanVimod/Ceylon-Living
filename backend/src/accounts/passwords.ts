import { config } from "../config";
import { UserError } from "../errors";
import { limitAttempts, needsCheck, recordFailure } from "../security/attempts";
import { CHECK_NEEDED, requirePerson } from "../security/person-check";
import { keepCookies, type Browser } from "./browser";
import { engine, errorCode, isRefusal } from "./engine";

// Signing up and in with a password. No answer here tells a stranger whether an email has an account.

const WRONG = "That email and password don’t match an account. Check them and try again.";

function leakedPassword(error: unknown): never {
  if (errorCode(error) === "PASSWORD_COMPROMISED")
    throw new UserError("Choose another password.", {
      password: "This password has appeared in a data breach. Choose one you haven’t used elsewhere.",
    });
  throw error;
}

/** Creates the account and sends a link to confirm the email. `next` is the page to open after confirming. */
export async function register(
  browser: Browser,
  input: { name: string; email: string; password: string; next: string; check: unknown },
): Promise<void> {
  const headers = await browser.headers();
  await limitAttempts("sign-up", input.email, headers);
  await requirePerson(input.check, headers);
  const { name, email, password } = input;
  await engine()
    .api.signUpEmail({ body: { name, email, password, callbackURL: config().SITE_URL + input.next }, headers })
    .catch(leakedPassword);
}

/** Signs in. "code-needed": the password was right, and the account also asks for a code (two-step.ts). */
export async function signIn(
  browser: Browser,
  input: { email: string; password: string; check: unknown },
): Promise<"signed-in" | "code-needed"> {
  const headers = await browser.headers();
  await limitAttempts("sign-in", input.email, headers);
  if (await needsCheck(input.email, headers)) await requirePerson(input.check, headers);
  try {
    const { headers: answer, response } = await engine().api.signInEmail({
      body: { email: input.email, password: input.password },
      headers,
      returnHeaders: true,
    });
    await keepCookies(browser, answer);
    return "twoFactorRedirect" in response && response.twoFactorRedirect ? "code-needed" : "signed-in";
  } catch (error) {
    // Only someone who knows the password sees this. Better Auth has sent a new link.
    if (errorCode(error) === "EMAIL_NOT_VERIFIED")
      throw new UserError("Confirm your email first: we’ve sent you a new link.");
    if (!isRefusal(error)) throw error;
    throw new UserError(WRONG, (await recordFailure(input.email, headers)) ? CHECK_NEEDED : undefined);
  }
}

/** Sends a reset link if the email has an account. The answer is the same if it hasn't. */
export async function requestPasswordReset(browser: Browser, input: { email: string; check: unknown }): Promise<void> {
  const headers = await browser.headers();
  await limitAttempts("reset", input.email, headers);
  await requirePerson(input.check, headers);
  await engine()
    .api.requestPasswordReset({
      body: { email: input.email, redirectTo: `${config().SITE_URL}/reset-password` },
      headers,
    })
    .catch((error: unknown) => {
      if (!isRefusal(error)) throw error;
    });
}

/** Saves a new password with the token from the emailed link, and signs the person out everywhere. */
export async function resetPassword(input: { token: string; password: string }): Promise<void> {
  try {
    await engine().api.resetPassword({ body: { token: input.token, newPassword: input.password } });
  } catch (error) {
    if (errorCode(error) === "INVALID_TOKEN")
      throw new UserError("This link has expired or was already used. Ask for a new one.");
    leakedPassword(error);
  }
}

/** Changes the password and signs the person out on their other devices. */
export async function changePassword(browser: Browser, input: { current: string; password: string }): Promise<void> {
  try {
    const { headers } = await engine().api.changePassword({
      body: { currentPassword: input.current, newPassword: input.password, revokeOtherSessions: true },
      headers: await browser.headers(),
      returnHeaders: true,
    });
    await keepCookies(browser, headers);
  } catch (error) {
    if (errorCode(error) === "INVALID_PASSWORD")
      throw new UserError("Check your current password.", { currentPassword: "That isn’t your current password." });
    if (errorCode(error) === "CREDENTIAL_ACCOUNT_NOT_FOUND")
      throw new UserError("This account has no password yet. Use “Forgot password” on the sign-in page to set one.");
    leakedPassword(error);
  }
}
