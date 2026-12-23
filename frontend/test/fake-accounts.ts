import type { Person } from "@ceyliving/backend/accounts";
import { samplePeople } from "@ceyliving/backend/sample-people";

// The sample people in memory, in place of the backend's database. The backend tests the real accounts.
// Use it with: vi.mock("@ceyliving/backend/accounts", () => import("../../test/fake-accounts"));

export const people = new Map<string, Person>();

export function resetPeople(): void {
  people.clear();
  for (const p of samplePeople(new Date()))
    people.set(p.id, { ...p, createdAt: p.createdAt.toISOString(), mutedUntil: p.mutedUntil?.toISOString() });
}
resetPeople();

export const findPerson = async (id: string) => people.get(id);
export const listPeople = async () => [...people.values()];
export const listAdminIds = async () => [...people.values()].filter((p) => p.role === "ADMIN").map((p) => p.id);

export async function changeRole(id: string, from: Person["role"], to: Person["role"]): Promise<boolean> {
  const person = people.get(id);
  if (person?.role !== from) return false;
  person.role = to;
  return true;
}

export async function restrictPosting(id: string, restriction: Partial<Person>): Promise<void> {
  Object.assign(people.get(id)!, restriction);
}
