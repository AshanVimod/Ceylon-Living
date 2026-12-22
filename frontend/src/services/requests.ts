import "server-only";
import { CUSTOM_REQUEST_EXPIRY_DAYS } from "@/lib/config";
import { daysSince } from "@/lib/format";
import type { CustomRequest, CustomRequestStatus } from "@/lib/types";
import { mockData } from "@/mocks/db";

const latestFirst = (a: CustomRequest, b: CustomRequest) => b.updatedAt.localeCompare(a.updatedAt);

export async function requestsOfCustomer(customerId: string): Promise<CustomRequest[]> {
  return mockData()
    .customRequests.filter((r) => r.customerId === customerId)
    .sort(latestFirst);
}

export async function requestsOfShop(shopId: string): Promise<CustomRequest[]> {
  return mockData()
    .customRequests.filter((r) => r.shopId === shopId)
    .sort(latestFirst);
}

/** A request nobody answered in time counts as expired. */
export function effectiveStatus(request: CustomRequest): CustomRequestStatus {
  const waiting = request.status === "OPEN" || request.status === "QUOTED";
  return waiting && daysSince(request.updatedAt) > CUSTOM_REQUEST_EXPIRY_DAYS ? "EXPIRED" : request.status;
}
