import "server-only";
import { UserError } from "@ceyliving/backend/errors";
import { limitUse } from "@ceyliving/backend/limits";
import { unstable_rethrow } from "next/navigation";
import type { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { currentUser, type SessionUser } from "./session";

export { UserError };

/** Runs an action: a UserError becomes a message on the form, anything else a general one. */
export async function runAction<R extends ActionResult>(body: () => Promise<R>): Promise<R | ActionResult> {
  try {
    return await body();
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof UserError) return { ok: false, message: error.message, fieldErrors: error.fieldErrors };
    console.error(error);
    return { ok: false, message: "Something went wrong on our side. Please try again." };
  }
}

/** Only for people's own account settings. Everything else uses requireActor. */
export async function requireSignedIn(): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) throw new UserError("Sign in to continue.");
  await limitUse("anyAction", user.id);
  return user;
}

/** For actions that ask for the current password or a code: nobody may guess them on a device left signed in. */
export async function requirePasswordTry(): Promise<void> {
  const user = await requireSignedIn();
  await limitUse("passwordCheck", user.id);
}

/** The person doing something. A seller or admin who skipped the second step may do nothing yet. */
export async function requireActor(): Promise<SessionUser> {
  const user = await requireSignedIn();
  if (user.needsTwoStep) throw new UserError("Set up two-step sign-in first. You’ll find it on your account page.");
  return user;
}

export async function requireAdmin(): Promise<SessionUser> {
  const user = await requireActor();
  if (user.role !== "ADMIN") throw new UserError("Only admins can do this.");
  return user;
}

export function parseInput<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  // An invisible character that programs send and the database can't store.
  if (JSON.stringify(input)?.includes("\\u0000")) throw new UserError("Remove the unusual characters and try again.");
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const fieldErrors: Record<string, string> = {};
  for (const issue of result.error.issues) fieldErrors[issue.path.map(String).join(".") || "form"] ??= issue.message;
  throw new UserError("Some details need fixing. They’re marked below.", fieldErrors);
}

export const formToObject = (form: FormData) => Object.fromEntries(form.entries());
