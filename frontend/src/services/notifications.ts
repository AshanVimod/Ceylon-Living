import "server-only";
import { listAdminIds } from "@ceyliving/backend/accounts";
import type { Notification, User } from "@/lib/types";
import { mockData } from "@/mocks/db";
import { newId } from "./action-helpers";

/** A person's own notifications, newest first. */
export async function myNotifications(
  user: Pick<User, "id">,
  limit?: number,
): Promise<{ items: Notification[]; unread: number }> {
  const all = mockData()
    .notifications.filter((n) => n.userId === user.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { items: all.slice(0, limit), unread: all.filter((n) => !n.readAt).length };
}

/** Adds a notification. Customers who ordered without an account have no id and get none. */
export function notify(userId: string | undefined, type: string, title: string, href: string): void {
  if (userId)
    mockData().notifications.push({
      id: newId("notif"),
      userId,
      type,
      title,
      href,
      createdAt: new Date().toISOString(),
    });
}

export async function notifyAdmins(type: string, title: string, href: string): Promise<void> {
  for (const id of await listAdminIds()) notify(id, type, title, href);
}
