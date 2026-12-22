import "server-only";
import type { AuditLogEntry } from "@/lib/types";
import { mockData } from "@/mocks/db";
import { newId } from "./action-helpers";

/** Records what an admin did, and why. Nothing in the site changes or removes these entries. */
export function audit(
  actorId: string,
  action: string,
  targetType: string,
  targetId: string,
  extra: Pick<AuditLogEntry, "reason" | "before" | "after"> = {},
): void {
  mockData().auditLog.push({
    id: newId("audit"),
    actorId,
    action,
    targetType,
    targetId,
    ...extra,
    createdAt: new Date().toISOString(),
  });
}

/** The audit log, newest first. */
export async function listAuditLog(): Promise<AuditLogEntry[]> {
  return mockData().auditLog.toReversed();
}
