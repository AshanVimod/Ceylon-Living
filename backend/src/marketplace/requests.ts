import { database, newId, transaction } from "../database/client";
import type { CustomRequest, CustomRequestStatus } from "../database/generated/client";
import { UserError } from "../errors";
import { CUSTOM_REQUEST_EXPIRY_DAYS, MS } from "../rules";
import { limitUse } from "../security/attempts";
import { assertChanged } from "./flow";
import { notify } from "./messages";
import { rupees } from "./money";
import { toRequest } from "./rows";
import { ownShop } from "./shops";

// A customer asks a maker for something made to order. The maker sends a price or declines.

const latestFirst = [{ updatedAt: "desc" as const }, { id: "asc" as const }];

export async function requestsOfCustomer(customerId: string) {
  return (await database().customRequest.findMany({ where: { customerId }, orderBy: latestFirst })).map(toRequest);
}

export async function requestsOfShop(shopId: string) {
  return (await database().customRequest.findMany({ where: { shopId }, orderBy: latestFirst })).map(toRequest);
}

export async function createRequest(
  customer: { id: string; name: string },
  input: { shopId: string; message: string; budgetCents?: number },
): Promise<void> {
  const shop = await database().shop.findFirst({ where: { id: input.shopId, status: "ACTIVE" } });
  if (!shop) throw new UserError("That maker isn’t taking requests right now.");
  if (shop.ownerId === customer.id) throw new UserError("You can’t send a request to your own shop.");
  await limitUse("customRequest", customer.id);
  await transaction(async (tx) => {
    await tx.customRequest.create({
      data: { ...input, id: newId("req"), customerId: customer.id, customerName: customer.name },
    });
    await notify(tx, shop.ownerId, {
      type: "request.created",
      title: `New custom request from ${customer.name}`,
      href: "/seller/requests",
      email: {
        text: ["A customer asks for something made to order. Send a price, or say that you can’t take it on."],
        label: "Open the request",
      },
    });
  });
}

/** The changes to a request, and who hears about it. */
type Change = Partial<
  Pick<CustomRequest, "quotePriceCents" | "quoteDays" | "quoteMessage" | "quotedAt" | "declineReason">
>;

async function change(
  requestId: string,
  who: { shopId: string } | { customerId: string },
  from: CustomRequestStatus[],
  status: CustomRequestStatus,
  data: Change = {},
) {
  return transaction(async (tx) => {
    const request = await tx.customRequest.findFirst({ where: { id: requestId, ...who }, include: { shop: true } });
    if (!request) throw new UserError("Request not found.");
    const isOld = Date.now() - request.updatedAt.getTime() > CUSTOM_REQUEST_EXPIRY_DAYS * MS.day;
    if (isOld || !from.includes(request.status)) throw new UserError("This request can’t be changed any more.");
    assertChanged(
      await tx.customRequest.updateMany({
        where: { id: requestId, status: request.status },
        data: { ...data, status, updatedAt: new Date() },
      }),
    );
    const byShop = "shopId" in who;
    const title =
      status === "QUOTED"
        ? `${request.shop.name} sent you a quote`
        : byShop
          ? `${request.shop.name} can’t take on your request`
          : `${request.customerName} ${status === "ACCEPTED" ? "accepted" : "declined"} your quote`;
    await notify(tx, byShop ? request.customerId : request.shop.ownerId, {
      type: `request.${status.toLowerCase()}`,
      title,
      href: byShop ? "/account/requests" : "/seller/requests",
      email:
        status === "QUOTED"
          ? { text: [`${rupees(data.quotePriceCents!)}, ready in ${data.quoteDays} days.`], label: "See the quote" }
          : status === "ACCEPTED"
            ? { text: ["Post the item so the customer can buy it."], label: "Open the request" }
            : undefined,
    });
  });
}

export async function quoteRequest(
  sellerId: string,
  { requestId, priceCents, days, message }: { requestId: string; priceCents: number; days: number; message?: string },
): Promise<void> {
  const { id: shopId } = await ownShop(database(), sellerId);
  const quote = { quotePriceCents: priceCents, quoteDays: days, quoteMessage: message ?? null, quotedAt: new Date() };
  await change(requestId, { shopId }, ["OPEN"], "QUOTED", quote);
}

export async function declineRequest(sellerId: string, requestId: string, declineReason?: string): Promise<void> {
  const { id: shopId } = await ownShop(database(), sellerId);
  await change(requestId, { shopId }, ["OPEN", "QUOTED"], "DECLINED", { declineReason: declineReason ?? null });
}

/** The customer accepts or declines a quote. */
export async function respondToQuote(customerId: string, requestId: string, accept: boolean): Promise<void> {
  await change(requestId, { customerId }, ["QUOTED"], accept ? "ACCEPTED" : "DECLINED");
}

/** Marks requests nobody answered in time. */
export async function expireRequests(now: Date): Promise<number> {
  const { count } = await database().customRequest.updateMany({
    where: {
      status: { in: ["OPEN", "QUOTED"] },
      updatedAt: { lt: new Date(now.getTime() - CUSTOM_REQUEST_EXPIRY_DAYS * MS.day) },
    },
    data: { status: "EXPIRED" },
  });
  return count;
}
