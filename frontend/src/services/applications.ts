import "server-only";
import type { SellerApplication } from "@/lib/types";
import { mockData } from "@/mocks/db";

/** A person's applications to open a shop, newest first. */
export async function applicationsOf(userId: string): Promise<SellerApplication[]> {
  return mockData()
    .applications.filter((a) => a.userId === userId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
