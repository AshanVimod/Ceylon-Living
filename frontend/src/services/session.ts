import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import type { Role, User } from "@/lib/types";
import { mockData } from "@/mocks/db";
import { DEMO_ACCOUNTS } from "@/mocks/demo-accounts";

// Who the site is viewed as. DEMO ONLY: the cookie just names a sample person, and anyone can change it.
// It protects nothing. Real sign-in comes with the backend.

export { DEMO_ACCOUNTS };
export const DEMO_USER_COOKIE = "ceyliving_demo_user";

export type SessionUser = User & { needsTwoStep?: boolean };

export interface Session {
  user: SessionUser;
}

/** Off on a published site, where anyone could become an admin and change where orders go. */
export function demoSignInAllowed(): boolean {
  return process.env.NODE_ENV !== "production" || process.env.ENABLE_DEMO_LOGIN === "true";
}

/** Who is viewing, or null. */
export async function currentUser(): Promise<SessionUser | null> {
  return (await getSession())?.user ?? null;
}

export async function getSession(): Promise<Session | null> {
  await connection(); // pages that depend on the viewer are never prepared in advance
  if (!demoSignInAllowed()) return null;
  const id = (await cookies()).get(DEMO_USER_COOKIE)?.value;
  if (!DEMO_ACCOUNTS.some((a) => a.id === id)) return null;
  const user = mockData().users.find((u) => u.id === id && !u.deletedAt);
  return user ? { user } : null;
}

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
  return user;
}

/** Only paths on this site may follow a sign-in, so a link can't send people elsewhere. */
export function safeNextPath(next: unknown, fallback = "/account"): string {
  if (typeof next !== "string" || !next.startsWith("/") || next.startsWith("//") || /[\\\s]/.test(next))
    return fallback;
  return next;
}
