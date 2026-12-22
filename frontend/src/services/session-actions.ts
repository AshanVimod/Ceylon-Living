"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { ActionResult } from "@/lib/action-result";
import { DEMO_ACCOUNTS, DEMO_USER_COOKIE, demoSignInAllowed, safeNextPath } from "./session";

export async function signOut(): Promise<void> {
  (await cookies()).delete(DEMO_USER_COOKIE);
  redirect("/");
}

/** Views the site as one of the sample people. */
export async function signInAsDemo(form: FormData): Promise<void> {
  const id = DEMO_ACCOUNTS.find((a) => a.id === form.get("userId"))?.id;
  if (!id || !demoSignInAllowed()) redirect("/signin");
  (await cookies()).set(DEMO_USER_COOKIE, id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
  });
  redirect(safeNextPath(form.get("next")));
}

/** The sign-in, sign-up and forgotten password forms. What is typed is neither read nor kept. */
export async function accountsComeLaterAction(): Promise<ActionResult> {
  return {
    ok: false,
    message: demoSignInAllowed()
      ? "Email accounts aren’t ready yet. Choose a demo account on the sign-in page instead."
      : "Email accounts aren’t ready yet. You can order without one.",
  };
}
