import { changeRole } from "../accounts/people";
import { database, newId, transaction } from "../database/client";
import type { BusinessType } from "../database/generated/client";
import { UserError } from "../errors";
import { MS, REAPPLY_WAIT_DAYS } from "../rules";
import { limitUse } from "../security/attempts";
import { assertCategories } from "./categories";
import { assertChanged, isDuplicate } from "./flow";
import { audit, notify, notifyAdmins } from "./messages";
import { assertPhotosUsable } from "./photos";
import { toApplication } from "./rows";
import { uniqueSlug } from "./shops";

// Applications to open a shop. Only an approved one makes a person a seller.

const newestFirst = [{ createdAt: "desc" as const }, { id: "asc" as const }];
const ALREADY = "You already have an application waiting for review.";

export async function applicationsOf(userId: string) {
  const rows = await database().sellerApplication.findMany({ where: { userId }, orderBy: newestFirst });
  return rows.map(toApplication);
}

export async function listApplications() {
  return (await database().sellerApplication.findMany({ orderBy: newestFirst })).map(toApplication);
}

export async function findApplicationById(id: string) {
  const row = await database().sellerApplication.findUnique({ where: { id } });
  return row ? toApplication(row) : undefined;
}

export interface ApplicationInput {
  applicantName: string;
  phone: string;
  businessType: BusinessType;
  businessRegNo?: string;
  shopName: string;
  craft: string;
  categorySlugs: string[];
  address: { line1: string; line2?: string; city: string; district: string; postalCode?: string };
  story: string;
  workPhotoIds: string[];
  socialUrl?: string;
}

/** A customer applies, or sends the application again after changes. */
export async function submitApplication(userId: string, { address, ...input }: ApplicationInput): Promise<void> {
  await limitUse("application", userId);
  try {
    await transaction(async (tx) => {
      const mine = await tx.sellerApplication.findMany({ where: { userId } });
      if (mine.some((a) => a.status === "PENDING")) throw new UserError(ALREADY);
      const open = mine.find((a) => a.status === "NEEDS_CHANGES");
      const waitFrom = Date.now() - REAPPLY_WAIT_DAYS * MS.day;
      if (!open && mine.some((a) => a.status === "REJECTED" && a.decidedAt && a.decidedAt.getTime() > waitFrom))
        throw new UserError(`You can apply again ${REAPPLY_WAIT_DAYS} days after the last decision.`);
      await assertCategories(tx, input.categorySlugs, "categorySlugs");
      await assertPhotosUsable(tx, userId, "APPLICATION_PHOTO", input.workPhotoIds, open?.workPhotoIds);

      const data = {
        ...input,
        businessRegNo: input.businessRegNo ?? null,
        socialUrl: input.socialUrl ?? null,
        addressLine1: address.line1,
        addressLine2: address.line2 ?? null,
        city: address.city,
        district: address.district,
        postalCode: address.postalCode ?? null,
        acceptedTermsAt: new Date(),
        status: "PENDING" as const,
      };
      const id = open?.id ?? newId("app");
      if (open) assertChanged(await tx.sellerApplication.updateMany({ where: { id, status: "NEEDS_CHANGES" }, data }));
      else await tx.sellerApplication.create({ data: { ...data, id, userId } });
      await notifyAdmins(tx, {
        type: "application.submitted",
        title: open ? `${input.shopName} updated their application` : `New seller application: ${input.shopName}`,
        href: `/admin/applications/${id}`,
      });
    });
  } catch (error) {
    if (isDuplicate(error)) throw new UserError(ALREADY);
    throw error;
  }
}

export type ApplicationDecision = {
  applicationId: string;
  decision: "approve" | "reject" | "changes";
  reason?: string;
};

/** An admin decides. Approving makes the person a seller, with a new shop to set up. */
export async function decideApplication(
  adminId: string,
  { applicationId, decision, reason }: ApplicationDecision,
): Promise<"APPROVED" | "REJECTED" | "NEEDS_CHANGES"> {
  const to = ({ approve: "APPROVED", reject: "REJECTED", changes: "NEEDS_CHANGES" } as const)[decision];
  await transaction(async (tx) => {
    const app = await tx.sellerApplication.findUnique({ where: { id: applicationId }, include: { user: true } });
    if (!app) throw new UserError("Application not found.");
    const { count } = await tx.sellerApplication.updateMany({
      where: { id: applicationId, status: "PENDING" },
      data: { status: to, decidedById: adminId, decidedAt: new Date(), adminNote: reason ?? null },
    });
    if (!count) throw new UserError("This application isn’t waiting for a decision.");

    if (to === "APPROVED") {
      if (!(await changeRole(app.userId, "CUSTOMER", "SELLER", tx)))
        throw new UserError("This person can no longer become a seller.");
      await tx.shop.create({
        data: {
          id: newId("shop"),
          ownerId: app.userId,
          slug: await uniqueSlug(app.shopName, async (slug) => (await tx.shop.count({ where: { slug } })) > 0),
          name: app.shopName,
          ownerName: app.user.name,
          district: app.district,
          craft: app.craft,
          story: app.story,
          quote: "",
          since: new Date().getFullYear(),
          // Application photos stay private, so the seller adds a logo and banner before the shop goes live.
          logoPhotoId: "",
          logoAlt: "",
          bannerPhotoId: "",
          bannerAlt: "",
          dispatchDays: "",
          returnPolicy: "",
          status: "DRAFT",
        },
      });
      await notify(tx, app.userId, {
        type: "application.approved",
        title: "Your shop is approved. Set it up to start selling.",
        href: "/seller",
        email: {
          subject: "Your CeyLiving shop is approved",
          text: [
            "Welcome to CeyLiving. Sign in again and set up two-step sign-in, which every seller needs.",
            "Then add your shop’s logo, banner, first item and bank details. Your shop opens when all of them are done.",
          ],
          label: "Set up your shop",
        },
      });
    } else {
      const rejected = to === "REJECTED";
      await notify(tx, app.userId, {
        type: `application.${to.toLowerCase()}`,
        title: rejected ? "Your seller application was not approved" : "Changes requested on your seller application",
        href: "/account",
        email: {
          text: [
            rejected
              ? "Thank you for applying to sell on CeyLiving. This time we can’t approve your application."
              : "We’d like a few changes to your seller application before we decide.",
            `Our note: ${reason}`,
          ],
          label: "See your application",
        },
      });
    }
    await audit(tx, adminId, `application.${to.toLowerCase()}`, "APPLICATION", applicationId, {
      reason,
      before: "PENDING",
      after: to,
    });
  });
  return to;
}
