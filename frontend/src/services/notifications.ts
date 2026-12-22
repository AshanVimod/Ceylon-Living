import "server-only";
import type { Notification, User } from "@/lib/types";
import { mockData } from "@/mocks/db";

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
