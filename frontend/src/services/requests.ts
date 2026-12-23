import "server-only";
import { CUSTOM_REQUEST_EXPIRY_DAYS } from "@/lib/config";
import { daysSince } from "@/lib/format";
import type { CustomRequest, CustomRequestStatus } from "@/lib/types";

export { requestsOfCustomer, requestsOfShop } from "@ceyliving/backend/marketplace";

/** A request nobody answered in time counts as expired, also before the worker has marked it. */
export function effectiveStatus(request: CustomRequest): CustomRequestStatus {
  const waiting = request.status === "OPEN" || request.status === "QUOTED";
  return waiting && daysSince(request.updatedAt) > CUSTOM_REQUEST_EXPIRY_DAYS ? "EXPIRED" : request.status;
}
