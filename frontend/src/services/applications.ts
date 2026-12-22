import "server-only";
import type { SellerApplication } from "@/lib/types";
import { mockData } from "@/mocks/db";

const newestFirst = (a: SellerApplication, b: SellerApplication) => b.createdAt.localeCompare(a.createdAt);

/** A person's applications to open a shop, newest first. */
export async function applicationsOf(userId: string): Promise<SellerApplication[]> {
  return (await listApplications()).filter((a) => a.userId === userId);
}

export async function listApplications(): Promise<SellerApplication[]> {
  return mockData().applications.toSorted(newestFirst);
}

export async function findApplicationById(id: string): Promise<SellerApplication | undefined> {
  return mockData().applications.find((a) => a.id === id);
}
