"use server";

import { refresh } from "next/cache";
import type { ActionResult } from "@/lib/action-result";
import { mockData } from "@/mocks/db";
import { getSession } from "./session";

export async function markNotificationsReadAction(): Promise<ActionResult> {
  const session = await getSession();
  if (!session) return { ok: false, message: "Sign in to continue." };
  const readAt = new Date().toISOString();
  for (const n of mockData().notifications) if (n.userId === session.user.id) n.readAt ??= readAt;
  refresh();
  return { ok: true, message: "All caught up." };
}
