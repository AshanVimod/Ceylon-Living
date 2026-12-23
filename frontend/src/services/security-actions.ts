"use server";

import * as accounts from "@ceyliving/backend/accounts";
import { refresh } from "next/cache";
import type { ActionResult, ActionState } from "@/lib/action-result";
import { appCodeSchema, changePasswordSchema, confirmPasswordSchema, passkeyIdSchema } from "@/lib/validation/auth";
import { formToObject, parseInput, requirePasswordTry, requireSignedIn, runAction } from "./action-helpers";
import { browser } from "./session";

// The signed-in person's password, authenticator app, recovery codes and passkeys.

export type AppSetupResult = ActionResult & { setup?: accounts.AppSetup };
/** Shown once. Only their hashes are kept. */
export type RecoveryCodesResult = ActionResult & { recoveryCodes?: string[] };

export async function changePasswordAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await requirePasswordTry();
    const { currentPassword, password } = parseInput(changePasswordSchema, formToObject(form));
    await accounts.changePassword(browser, { current: currentPassword, password });
    return { ok: true, message: "Password changed. You’ve been signed out everywhere else." };
  });
}

/** Step 1 of adding an authenticator app. Nothing changes at sign-in until step 2. */
export async function startAppSetupAction(_: ActionState, form: FormData): Promise<AppSetupResult> {
  return runAction<AppSetupResult>(async () => {
    await requirePasswordTry();
    const { password } = parseInput(confirmPasswordSchema, formToObject(form));
    return { ok: true, setup: await accounts.startAppSetup(browser, password) };
  });
}

/** Step 2: the first code from the app turns it on. */
export async function confirmAppSetupAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await requirePasswordTry();
    await accounts.confirmAppSetup(browser, parseInput(appCodeSchema, formToObject(form)).code);
    return { ok: true, message: "Two-step sign-in is on. You’ve been signed out on your other devices." };
  });
}

export async function newRecoveryCodesAction(_: ActionState, form: FormData): Promise<RecoveryCodesResult> {
  return runAction<RecoveryCodesResult>(async () => {
    await requirePasswordTry();
    const { password } = parseInput(confirmPasswordSchema, formToObject(form));
    return { ok: true, recoveryCodes: await accounts.newRecoveryCodes(browser, password) };
  });
}

export async function turnOffAppAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await requirePasswordTry();
    await accounts.turnOffApp(browser, parseInput(confirmPasswordSchema, formToObject(form)).password);
    refresh();
    return { ok: true, message: "Two-step sign-in with an app is off." };
  });
}

export async function removePasskeyAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await requireSignedIn();
    await accounts.removePasskey(browser, parseInput(passkeyIdSchema, formToObject(form)).passkeyId);
    refresh();
    return { ok: true, message: "Passkey removed." };
  });
}
