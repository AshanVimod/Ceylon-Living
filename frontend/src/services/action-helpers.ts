import "server-only";
import { unstable_rethrow } from "next/navigation";
import type { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { currentUser, type SessionUser } from "./session";

/** A problem the person can fix. Its message is shown to them. */
export class UserError extends Error {
  constructor(
    message: string,
    readonly fieldErrors?: Record<string, string>,
  ) {
    super(message);
  }
}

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

export async function requireActor(): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) throw new UserError("Sign in to continue.");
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
