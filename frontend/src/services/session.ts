import "server-only";
import { demoSignInAllowed, signedInPerson, type Browser, type SignedInPerson } from "@ceyliving/backend/accounts";
import { DEMO_ACCOUNTS } from "@ceyliving/backend/sample-people";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import type { Role } from "@/lib/types";

// Who is signed in. The rules for passwords and sessions are in backend/src/accounts.

export { DEMO_ACCOUNTS, demoSignInAllowed };
export type SessionUser = SignedInPerson;

export interface Session {
  user: SessionUser;
}

/** Cookies set during a request. Next.js keeps showing the old ones until the next request. */
const changedCookies = new WeakMap<object, Map<string, string>>();

/** The visitor's browser, for the backend. */
export const browser: Browser = {
  async headers() {
    const request = await headers();
    const changed = changedCookies.get(request);
    if (!changed) return new Headers(request);
    const pairs = (request.get("cookie") ?? "").split(/;\s*/).filter((p) => p && !changed.has(p.split("=")[0]!));
    for (const [name, value] of changed) if (value) pairs.push(`${name}=${encodeURIComponent(value)}`);
    const result = new Headers(request);
    result.set("cookie", pairs.join("; "));
    return result;
  },
  async setCookies(list) {
    const [request, store] = [await headers(), await cookies()];
    const changed = changedCookies.get(request) ?? new Map<string, string>();
    for (const { name, value, ...options } of list) {
      store.set(name, value, options);
      changed.set(name, options.maxAge === 0 ? "" : value);
    }
    changedCookies.set(request, changed);
  },
};

/** Who is viewing, or null. */
export async function currentUser(): Promise<SessionUser | null> {
  return (await getSession())?.user ?? null;
}

/** Asked once per page, however many parts of it want to know. */
export const getSession = cache(async (): Promise<Session | null> => {
  await connection(); // pages that depend on the viewer are never prepared in advance
  const user = await signedInPerson(browser);
  return user ? { user } : null;
});

/** Sends visitors to sign in and then back to `next`, a path on this site. */
export async function requireUser(next: string): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) redirect(`/signin?next=${encodeURIComponent(next)}`);
  return user;
}

/** For seller and admin pages. People with another role go to their account page. */
export async function requireRole(roles: Role[], next: string): Promise<SessionUser> {
  const user = await requireUser(next);
  if (!roles.includes(user.role)) redirect("/account");
  if (user.needsTwoStep) redirect(`/account/two-step?next=${encodeURIComponent(next)}`);
  return user;
}

/** Only paths on this site may follow a sign-in, so a link can't send people elsewhere. */
export function safeNextPath(next: unknown, fallback = "/account"): string {
  if (typeof next !== "string" || !next.startsWith("/") || next.startsWith("//") || /[\\\s]/.test(next))
    return fallback;
  return next;
}
