import { config } from "../config";
import { UserError } from "../errors";
import { visitorAddress } from "./visitor-address";

// Cloudflare Turnstile. The browser only passes on a token; here Cloudflare is asked whether it is real and unused.
// No token, a refusal, or no answer in time all count as "not a person", and the visitor can try again.

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const MESSAGE = "Complete the check that you’re a person, then try again.";

/** This field error makes the form show the check. */
export const CHECK_NEEDED = { turnstile: MESSAGE };

export const personCheckSiteKey = () => config().TURNSTILE_SITE_KEY;

export async function requirePerson(token: unknown, headers: Headers): Promise<void> {
  if (!(await isPerson(token, headers))) throw new UserError(MESSAGE, CHECK_NEEDED);
}

async function isPerson(token: unknown, headers: Headers): Promise<boolean> {
  if (typeof token !== "string" || !token || token.length > 2048) return false;
  const body = new URLSearchParams({ secret: config().TURNSTILE_SECRET_KEY, response: token });
  const address = visitorAddress(headers);
  if (address && !address.endsWith("::")) body.set("remoteip", address);
  try {
    const response = await fetch(VERIFY_URL, { method: "POST", body, signal: AbortSignal.timeout(5000) });
    return response.ok && ((await response.json()) as { success?: unknown }).success === true;
  } catch (error) {
    console.error("The person check couldn't be reached:", error instanceof Error ? error.name : "unknown");
    return false;
  }
}
