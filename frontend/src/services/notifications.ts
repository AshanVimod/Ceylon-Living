import "server-only";
import { notificationsOf } from "@ceyliving/backend/marketplace";
import type { User } from "@/lib/types";

/** A person's own notifications, newest first, and how many are unread. */
export const myNotifications = (user: Pick<User, "id">, limit?: number) => notificationsOf(user.id, limit);
