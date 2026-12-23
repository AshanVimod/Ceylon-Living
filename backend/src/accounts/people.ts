import { database, newId, type Tx } from "../database/client";
import type { Address as AddressRow, User as UserRow } from "../database/generated/client";
import { UserError } from "../errors";

// The people with an account, and their saved addresses.

export interface Person {
  id: string;
  name: string;
  email: string;
  phone?: string;
  role: "CUSTOMER" | "SELLER" | "ADMIN";
  emailVerified: boolean;
  postingRestriction: "NONE" | "MUTED" | "BANNED";
  mutedUntil?: string;
  restrictionReason?: string;
  createdAt: string;
  deletedAt?: string;
}

export interface SavedAddress {
  id: string;
  userId: string;
  label: string;
  recipientName: string;
  line1: string;
  line2?: string;
  city: string;
  district: string;
  postalCode?: string;
  phone: string;
}

const MAX_ADDRESSES = 5;
const FORMER = "Former customer";

const toPerson = (row: UserRow): Person => ({
  id: row.id,
  name: row.name,
  email: row.email,
  phone: row.phone ?? undefined,
  role: row.role,
  emailVerified: row.emailVerified,
  postingRestriction: row.postingRestriction,
  mutedUntil: row.mutedUntil?.toISOString(),
  restrictionReason: row.restrictionReason ?? undefined,
  createdAt: row.createdAt.toISOString(),
  deletedAt: row.deletedAt?.toISOString(),
});

const toAddress = (row: AddressRow): SavedAddress => ({
  ...row,
  line2: row.line2 ?? undefined,
  postalCode: row.postalCode ?? undefined,
});

export async function findPerson(id: string): Promise<Person | undefined> {
  const row = await database().user.findUnique({ where: { id } });
  return row ? toPerson(row) : undefined;
}

/** Everyone, oldest account first. */
export async function listPeople(): Promise<Person[]> {
  const rows = await database().user.findMany({ orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  return rows.map(toPerson);
}

export async function listAdminIds(db: Tx = database()): Promise<string[]> {
  const rows = await db.user.findMany({ where: { role: "ADMIN", deletedAt: null }, select: { id: true } });
  return rows.map((row) => row.id);
}

export async function updateProfile(id: string, { name, phone }: { name: string; phone?: string }): Promise<void> {
  await database().user.update({ where: { id }, data: { name, phone: phone ?? null } });
}

/**
 * Changes someone's role, and signs them out: they sign in again with the new one. False when their role isn't `from`
 * (any more), so two admins deciding at once can't both succeed.
 */
export async function changeRole(id: string, from: Person["role"], to: Person["role"], tx: Tx): Promise<boolean> {
  const { count } = await tx.user.updateMany({ where: { id, role: from, deletedAt: null }, data: { role: to } });
  if (count) await tx.session.deleteMany({ where: { userId: id } });
  return count > 0;
}

/** Locks the admins, so two of them can't take each other's access away at the same moment. Returns their ids. */
export async function lockAdmins(tx: Tx): Promise<string[]> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM users WHERE role = 'ADMIN' AND deleted_at IS NULL ORDER BY id FOR UPDATE`;
  return rows.map((row) => row.id);
}

/** Limits, or gives back, someone's right to post reviews and questions. */
export async function restrictPosting(
  id: string,
  restriction: { postingRestriction: Person["postingRestriction"]; mutedUntil?: string; restrictionReason?: string },
  db: Tx = database(),
): Promise<void> {
  await db.user.update({
    where: { id },
    data: {
      postingRestriction: restriction.postingRestriction,
      mutedUntil: restriction.mutedUntil ? new Date(restriction.mutedUntil) : null,
      restrictionReason: restriction.restrictionReason ?? null,
    },
  });
}

export async function addressesOf(userId: string): Promise<SavedAddress[]> {
  const rows = await database().address.findMany({ where: { userId }, orderBy: { id: "asc" } });
  return rows.map(toAddress);
}

export async function addAddress(userId: string, address: Omit<SavedAddress, "id" | "userId">): Promise<void> {
  if ((await database().address.count({ where: { userId } })) >= MAX_ADDRESSES)
    throw new UserError(`You can save up to ${MAX_ADDRESSES} addresses. Delete one first.`);
  await database().address.create({ data: { ...address, id: newId("addr"), userId } });
}

/** Only the person's own address: someone else's is "not found". */
export async function deleteAddress(userId: string, id: string): Promise<void> {
  const { count } = await database().address.deleteMany({ where: { id, userId } });
  if (!count) throw new UserError("We couldn’t find that address.");
}

/** Removes the person's details and every way to sign in. The empty row stays, because orders point to it. */
export async function anonymisePerson(id: string, tx: Tx): Promise<void> {
  await tx.session.deleteMany({ where: { userId: id } });
  await tx.account.deleteMany({ where: { userId: id } });
  await tx.twoFactor.deleteMany({ where: { userId: id } });
  await tx.passkey.deleteMany({ where: { userId: id } });
  await tx.address.deleteMany({ where: { userId: id } });
  await tx.user.update({
    where: { id },
    data: {
      name: FORMER,
      email: `deleted-${id}@invalid`,
      phone: null,
      image: null,
      mutedUntil: null,
      postingRestriction: "NONE",
      restrictionReason: null,
      twoFactorEnabled: false,
      deletedAt: new Date(),
    },
  });
}
