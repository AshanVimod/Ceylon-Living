"use server";

import { markNotificationsRead } from "@ceyliving/backend/marketplace";
import { refresh } from "next/cache";
import type { ActionResult } from "@/lib/action-result";
import { requireSignedIn, runAction } from "./action-helpers";

export async function markNotificationsReadAction(): Promise<ActionResult> {
  return runAction(async () => {
    await markNotificationsRead((await requireSignedIn()).id);
    refresh();
    return { ok: true, message: "All caught up." };
  });
}
