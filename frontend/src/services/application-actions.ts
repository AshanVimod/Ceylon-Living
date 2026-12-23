"use server";

import { changeRole, findPerson } from "@ceyliving/backend/accounts";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionResult, ActionState } from "@/lib/action-result";
import { REAPPLY_WAIT_DAYS } from "@/lib/config";
import { daysSince } from "@/lib/format";
import { applicationSchema, decisionSchema } from "@/lib/validation/application";
import { mockData } from "@/mocks/db";
import { formToObject, newId, parseInput, requireActor, requireAdmin, runAction, UserError } from "./action-helpers";
import { applicationsOf } from "./applications";
import { audit } from "./audit";
import { notify, notifyAdmins } from "./notifications";
import { assertPhotosUsable } from "./photos";
import { uniqueSlug } from "./shops";

/** A customer applies to open a shop, or sends the application again after changes. */
export async function submitApplicationAction(_: ActionState, form: FormData): Promise<ActionResult> {
  const result = await runAction(async () => {
    const actor = await requireActor();
    if (actor.role !== "CUSTOMER") throw new UserError("Only customer accounts can apply to open a shop.");
    const raw = formToObject(form);
    const address = Object.fromEntries(
      ["line1", "line2", "city", "district", "postalCode"].map((k) => [k, raw[`address.${k}`]]),
    );
    const { acceptTerms, ...input } = parseInput(applicationSchema, {
      ...raw,
      categorySlugs: form.getAll("categorySlugs").map(String),
      workPhotoIds: form.getAll("workPhotoIds").map(String),
      address,
    });
    void acceptTerms; // required by the schema; the time it was accepted is kept below

    const mine = await applicationsOf(actor.id);
    const open = mine.find((a) => a.status === "PENDING" || a.status === "NEEDS_CHANGES");
    if (open?.status === "PENDING") throw new UserError("You already have an application waiting for review.");
    if (!open && mine.some((a) => a.status === "REJECTED" && a.decidedAt && daysSince(a.decidedAt) < REAPPLY_WAIT_DAYS))
      throw new UserError(`You can apply again ${REAPPLY_WAIT_DAYS} days after the last decision.`);
    assertPhotosUsable(actor.id, "APPLICATION_PHOTO", input.workPhotoIds, open?.workPhotoIds);

    const now = new Date().toISOString();
    const fields = { ...input, acceptedTermsAt: now, updatedAt: now, status: "PENDING" as const };
    const application = open ?? { ...fields, id: newId("app"), userId: actor.id, createdAt: now };
    if (open) Object.assign(open, fields);
    else mockData().applications.push(application);
    const title = open ? `${input.shopName} updated their application` : `New seller application: ${input.shopName}`;
    await notifyAdmins("application.submitted", title, `/admin/applications/${application.id}`);
    return { ok: true };
  });
  if (result.ok) redirect("/sell/apply/submitted");
  return result;
}

/** An admin decides. Approving makes the person a seller, with a new shop to set up. */
export async function decideApplicationAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireAdmin();
    const input = parseInput(decisionSchema, formToObject(form));
    const d = mockData();
    const app = d.applications.find((a) => a.id === input.applicationId);
    if (!app) throw new UserError("Application not found.");
    if (app.status !== "PENDING") throw new UserError("This application isn’t waiting for a decision.");
    const applicant = await findPerson(app.userId);
    // Their role changes first, and only from customer, so an application can't be approved twice.
    if (input.decision === "approve" && !(await changeRole(app.userId, "CUSTOMER", "SELLER")))
      throw new UserError("This person can no longer become a seller.");

    const to = input.decision === "approve" ? "APPROVED" : input.decision === "reject" ? "REJECTED" : "NEEDS_CHANGES";
    const reason = input.decision === "approve" ? undefined : input.reason;
    const now = new Date().toISOString();
    Object.assign(app, { status: to, decidedById: admin.id, decidedAt: now, updatedAt: now, adminNote: reason });
    if (to === "APPROVED" && applicant) {
      d.shops.push({
        id: newId("shop"),
        ownerId: applicant.id,
        slug: uniqueSlug(
          app.shopName,
          d.shops.map((s) => s.slug),
        ),
        name: app.shopName,
        ownerName: applicant.name,
        district: app.address.district,
        craft: app.craft,
        story: app.story,
        quote: "",
        since: new Date().getFullYear(),
        isVerified: false,
        // Application photos stay private, so the seller adds a logo and banner before the shop goes live.
        logo: { id: "", alt: "" },
        banner: { id: "", alt: "" },
        dispatchDays: "",
        returnPolicy: "",
        status: "DRAFT",
        createdAt: now,
        updatedAt: now,
      });
      notify(app.userId, "application.approved", "Your shop is approved. Set it up to start selling.", "/seller");
    } else {
      const title =
        to === "REJECTED" ? "Your seller application was not approved" : "Changes requested on your seller application";
      notify(app.userId, `application.${to.toLowerCase()}`, title, "/account");
    }
    audit(admin.id, `application.${to.toLowerCase()}`, "APPLICATION", app.id, { reason, before: "PENDING", after: to });
    refresh();
    return {
      ok: true,
      message: `Application ${to === "NEEDS_CHANGES" ? "sent back for changes" : to.toLowerCase()}.`,
    };
  });
}
