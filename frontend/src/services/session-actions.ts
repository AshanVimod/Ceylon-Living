"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { DEMO_USER_COOKIE } from "./session";

export async function signOut(): Promise<void> {
  (await cookies()).delete(DEMO_USER_COOKIE);
  redirect("/");
}
