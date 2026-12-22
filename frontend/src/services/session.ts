import "server-only";
import { cookies } from "next/headers";
import type { User } from "@/lib/types";
import { mockData } from "@/mocks/db";
import { DEMO_ACCOUNTS } from "@/mocks/demo-accounts";

// Who the site is viewed as. DEMO ONLY: the cookie just names a sample person, and anyone can change it.
// It protects nothing. Real sign-in comes with the backend.

export const DEMO_USER_COOKIE = "ceyliving_demo_user";

export type SessionUser = User & { needsTwoStep?: boolean };

export interface Session {
  user: SessionUser;
}

/** Who is viewing, or null. */
export async function currentUser(): Promise<SessionUser | null> {
  return (await getSession())?.user ?? null;
}

export async function getSession(): Promise<Session | null> {
  const id = (await cookies()).get(DEMO_USER_COOKIE)?.value;
  if (!DEMO_ACCOUNTS.some((a) => a.id === id)) return null;
  const user = mockData().users.find((u) => u.id === id);
  return user ? { user } : null;
}
