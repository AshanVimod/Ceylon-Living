import { listAdminIds } from "../accounts/people";
import { database, newId, type Tx } from "../database/client";
import { queueEmail } from "../email/outbox";
import { plain } from "./rows";

// Telling people what happened: notifications on the site, emails, and the admins' audit log. All of it is saved in
// the same transaction as the change itself, so there is never one without the other.

interface News {
  type: string;
  title: string;
  href: string;
  /** Also send it by email, with these words. */
  email?: { subject?: string; text: string[]; label: string };
}

/** Customers who ordered without an account have no id. They hear from us on WhatsApp. */
export async function notify(tx: Tx, userId: string | null | undefined, news: News): Promise<void> {
  if (!userId) return;
  const { email, ...notification } = news;
  await tx.notification.create({ data: { id: newId("notif"), userId, ...notification } });
  if (email)
    await queueEmail(
      "news",
      userId,
      { subject: email.subject ?? news.title, text: email.text, label: email.label, path: news.href },
      tx,
    );
}

export async function notifyAdmins(tx: Tx, news: News): Promise<void> {
  for (const id of await listAdminIds(tx)) await notify(tx, id, news);
}

/** A person's newest notifications. */
export async function notificationsOf(userId: string, limit = 200) {
  const db = database();
  const [items, unread] = await Promise.all([
    db.notification.findMany({ where: { userId }, orderBy: [{ createdAt: "desc" }, { id: "asc" }], take: limit }),
    db.notification.count({ where: { userId, readAt: null } }),
  ]);
  return { items: plain(items), unread };
}

export async function markNotificationsRead(userId: string): Promise<void> {
  await database().notification.updateMany({ where: { userId, readAt: null }, data: { readAt: new Date() } });
}

/** Records what an admin did, and why. `actorId` is null when the site did it by itself. */
export async function audit(
  tx: Tx,
  actorId: string | null,
  action: string,
  targetType: string,
  targetId: string,
  extra: { reason?: string; before?: string | object; after?: string | object } = {},
): Promise<void> {
  await tx.auditEntry.create({ data: { id: newId("audit"), actorId, action, targetType, targetId, ...extra } });
}

/** The newest entries first. */
export async function listAuditLog(limit = 500) {
  return entries(undefined, limit);
}

/** What admins did to one person, shop, item or order. */
export async function auditLogOf(...targetIds: string[]) {
  return entries({ in: targetIds }, 200);
}

async function entries(targetId: { in: string[] } | undefined, take: number) {
  const rows = await database().auditEntry.findMany({
    where: { targetId },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    take,
  });
  return rows.map(({ before, after, ...row }) => ({
    ...plain(row),
    before: before as unknown,
    after: after as unknown,
  }));
}
