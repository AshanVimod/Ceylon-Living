"use server";

import * as accounts from "@ceyliving/backend/accounts";
import { redirect } from "next/navigation";
import type { ActionResult, ActionState } from "@/lib/action-result";
import {
  forgotPasswordSchema,
  registerSchema,
  resetPasswordSchema,
  signInSchema,
  twoStepSignInSchema,
} from "@/lib/validation/auth";
import { formToObject, parseInput, runAction } from "./action-helpers";
import { browser, DEMO_ACCOUNTS, safeNextPath } from "./session";

/** The answer of the "are you a person" check, which Cloudflare's box adds to the form. */
const checkIn = (form: FormData) => form.get("cf-turnstile-response");

export async function registerAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const input = parseInput(registerSchema, formToObject(form));
    await accounts.register(browser, { ...input, next: safeNextPath(input.next), check: checkIn(form) });
    return {
      ok: true,
      message: `Check ${input.email} for a link to confirm your address. It works once, for 1 hour.`,
    };
  });
}

export async function signInAction(_: ActionState, form: FormData): Promise<ActionResult> {
  let next = "/account";
  const result = await runAction(async () => {
    const input = parseInput(signInSchema, formToObject(form));
    next = safeNextPath(input.next);
    const answer = await accounts.signIn(browser, { ...input, check: checkIn(form) });
    if (answer === "code-needed") next = `/signin/two-step?next=${encodeURIComponent(next)}`;
    return { ok: true };
  });
  if (!result.ok) return result;
  redirect(next);
}

/** The second step, after the password. */
export async function verifyTwoStepAction(_: ActionState, form: FormData): Promise<ActionResult> {
  let next = "/account";
  const result = await runAction(async () => {
    const input = parseInput(twoStepSignInSchema, formToObject(form));
    next = safeNextPath(input.next);
    await accounts.finishSignIn(browser, input);
    return { ok: true };
  });
  if (!result.ok) return result;
  redirect(next);
}

export async function forgotPasswordAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const { email } = parseInput(forgotPasswordSchema, formToObject(form));
    await accounts.requestPasswordReset(browser, { email, check: checkIn(form) });
    return {
      ok: true,
      message: "If an account exists for that email, we’ve sent a link. It works once, for 1 hour.",
    };
  });
}

export async function resetPasswordAction(_: ActionState, form: FormData): Promise<ActionResult> {
  const result = await runAction(async () => {
    await accounts.resetPassword(parseInput(resetPasswordSchema, formToObject(form)));
    return { ok: true };
  });
  if (!result.ok) return result;
  redirect("/signin?reset=1");
}

export async function signOut(): Promise<void> {
  await accounts.signOut(browser);
  redirect("/");
}

export async function signOutEverywhere(): Promise<void> {
  await accounts.signOutEverywhere(browser);
  redirect("/signin?signedOut=everywhere");
}

/** Development only: views the site as one of the sample people. */
export async function signInAsDemo(form: FormData): Promise<void> {
  const id = DEMO_ACCOUNTS.find((a) => a.id === form.get("userId"))?.id;
  if (!id || !(await accounts.signInAsSample(browser, id))) redirect("/signin");
  redirect(safeNextPath(form.get("next")));
}
