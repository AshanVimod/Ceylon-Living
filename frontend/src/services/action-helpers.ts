import "server-only";
import { UserError } from "@ceyliving/backend/errors";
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
  return user;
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
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const fieldErrors: Record<string, string> = {};
  for (const issue of result.error.issues) fieldErrors[issue.path.map(String).join(".") || "form"] ??= issue.message;
  throw new UserError("Some details need fixing. They’re marked below.", fieldErrors);
}

export const formToObject = (form: FormData) => Object.fromEntries(form.entries());

export const newId = (prefix: string) => `${prefix}_${crypto.randomUUID()}`;
