import { describe, expect, it } from "vitest";
import { itemId, shopId } from "../../prisma/sample/marketplace";
import { deliverEmails, useTestDatabase } from "../../test/helpers";
import { database } from "../database/client";
import { MS } from "../rules";
import { runAutomaticTasks } from "./automatic";
import {
  adminCounts,
  answerQuestion,
  askQuestion,
  closeReport,
  createRequest,
  createReview,
  deleteMyAccount,
  editReview,
  exportMyData,
  listReports,
  makeAdmin,
  moderate,
  moderationQueue,
  publicReviewsOfProduct,
  quoteRequest,
  replyToReview,
  report,
  requestsOfCustomer,
  respondToQuote,
  restrictPerson,
  reviewEligibility,
  toggleHelpful,
} from "./index";

useTestDatabase({ marketplace: true });

const ADMIN = "user_admin";
const SELLER = "user_seller";
const CUSTOMER = { id: "user_customer", name: "Anushka Perera" };
const OTHER = { id: "user_applicant", name: "Tharindu Silva" };
const NAGA = itemId("naga-raksha-mask");
const HANGER = itemId("macrame-plant-hanger"); // delivered to the customer, not reviewed
const MASKS = shopId("ambalangoda-mask-house");
const reason = "A clear reason for the record";
const aReview = () => database().review.findFirstOrThrow({ where: { productId: NAGA, authorId: "user_reviewer_1" } });

describe("reviews", () => {
  it("come only from someone who received the item, once", async () => {
    expect(await reviewEligibility(OTHER.id, HANGER)).toMatchObject({ canReview: false });
    const mine = await reviewEligibility(CUSTOMER.id, HANGER);
    if (!mine.canReview) throw new Error("should be able to review");
    const review = { orderItemId: mine.orderItemId, rating: 5, comment: "Lovely work, thank you" };
    await expect(createReview(OTHER, review)).rejects.toThrow("after you receive it");
    const twice = [createReview(CUSTOMER, review), createReview(CUSTOMER, review)];
    expect((await Promise.allSettled(twice)).filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await reviewEligibility(CUSTOMER.id, HANGER)).toMatchObject({ canReview: false });
  });

  it("are edited by their author and answered by the shop, nobody else", async () => {
    const { id } = await aReview();
    await expect(editReview(OTHER.id, { reviewId: id, rating: 1 })).rejects.toThrow("not found");
    await expect(replyToReview("user_owner_nool-and-knot", { reviewId: id, body: "Hi" })).rejects.toThrow("not found");
    await replyToReview(SELLER, { reviewId: id, body: "Thank you" });
    expect(await aReview()).toMatchObject({ sellerReply: "Thank you" });
  });

  it("count one helpful vote per person, and none from the author", async () => {
    const { id, authorId } = await aReview();
    await expect(toggleHelpful(authorId, "REVIEW", id)).rejects.toThrow("your own post");
    expect(await toggleHelpful(OTHER.id, "REVIEW", id)).toBe(true);
    expect(await toggleHelpful(OTHER.id, "REVIEW", id)).toBe(false);
    expect(await database().helpfulVote.count()).toBe(0);
  });
});

describe("questions", () => {
  it("are answered by the shop or an admin, and the customer hears about it", async () => {
    await askQuestion(CUSTOMER, { productId: HANGER, body: "How long is the cord?" });
    const { id } = await database().productQuestion.findFirstOrThrow({ where: { productId: HANGER } });
    const answer = (user: string, role: string) => answerQuestion({ id: user, role }, { questionId: id, body: "1 m" });
    await expect(answer(SELLER, "SELLER")).rejects.toThrow("not found");
    await answer("user_owner_nool-and-knot", "SELLER");
    const told = await database().notification.findFirstOrThrow({ where: { type: "question.answered" } });
    expect(told).toMatchObject({ userId: CUSTOMER.id, title: "Nool & Knot answered your question" });
    await expect(askQuestion({ ...CUSTOMER, id: SELLER }, { productId: NAGA, body: "?" })).rejects.toThrow("your own");
  });

  it("can't be asked without end", async () => {
    const ask = () => askQuestion(CUSTOMER, { productId: HANGER, body: "How long is the cord?" });
    for (let i = 0; i < 5; i++) await ask();
    await expect(ask()).rejects.toThrow("many times");
  });
});

describe("reports", () => {
  const reportReview = async (who: string) =>
    report(who, { targetType: "REVIEW", targetId: (await aReview()).id, reason: "Spam" });

  it("hide a post after three people, until an admin decides", async () => {
    const { id } = await aReview();
    await reportReview(CUSTOMER.id);
    await expect(reportReview(CUSTOMER.id)).rejects.toThrow("already reported");
    expect(await reportReview(OTHER.id)).toEqual({ hidden: false });
    expect(await reportReview(SELLER)).toEqual({ hidden: true });
    expect((await publicReviewsOfProduct(NAGA)).map((r) => r.id)).not.toContain(id);
    expect(await adminCounts()).toMatchObject({ openReports: 3, flaggedContent: 1, autoHidden: 1 });
    expect((await moderationQueue({ view: "reported" }))[0]).toMatchObject({ id, openReports: 3, status: "HIDDEN" });

    await moderate(ADMIN, { targetType: "REVIEW", targetId: id, action: "restore" });
    expect((await publicReviewsOfProduct(NAGA)).map((r) => r.id)).toContain(id);
    expect(await adminCounts()).toMatchObject({ openReports: 0, autoHidden: 0 });
  });

  it("are closed with a reason, once", async () => {
    await report(CUSTOMER.id, { targetType: "PRODUCT", targetId: NAGA, reason: "Prohibited item" });
    const [open] = await listReports("OPEN");
    expect(open).toMatchObject({ reporterName: CUSTOMER.name, about: { text: "Item: Naga Raksha mask" } });
    await closeReport(ADMIN, { reportId: open!.id, status: "DISMISSED", reason });
    expect(await listReports("DISMISSED")).toMatchObject([{ resolution: reason }]);
    await expect(closeReport(ADMIN, { reportId: open!.id, status: "RESOLVED", reason })).rejects.toThrow("closed");
  });
});

describe("admins", () => {
  it("delete a post with its text, and tell the author why", async () => {
    const { id } = await aReview();
    await moderate(ADMIN, { targetType: "REVIEW", targetId: id, action: "delete", reason });
    expect(await aReview()).toMatchObject({ status: "DELETED", comment: null });
    expect((await deliverEmails())[0]!.text).toContain(reason);
  });

  it("can't mute each other, and make only customers admins", async () => {
    await expect(restrictPerson(ADMIN, { userId: ADMIN, action: "ban", reason })).rejects.toThrow("Admins can’t");
    await expect(makeAdmin(ADMIN, SELLER, reason)).rejects.toThrow("Only customers");
    await makeAdmin(ADMIN, OTHER.id, reason);
    await expect(restrictPerson(ADMIN, { userId: OTHER.id, action: "ban", reason })).rejects.toThrow("Admins can’t");
  });

  it("leave a record that even the website can't change", async () => {
    await restrictPerson(ADMIN, { userId: OTHER.id, action: "mute", days: 7, reason });
    await expect(database().auditEntry.deleteMany()).rejects.toThrow();
    await expect(database().auditEntry.updateMany({ data: { reason: "x" } })).rejects.toThrow();
    expect(await database().auditEntry.count()).toBe(1);
  });
});

describe("custom requests", () => {
  const send = () => createRequest(CUSTOMER, { shopId: MASKS, message: "A mask for my door, 60 cm" });
  const quote = { priceCents: 900000, days: 14 };

  it("get a price from the shop that was asked, and an answer from the customer who asked", async () => {
    await send();
    const { id } = (await requestsOfCustomer(CUSTOMER.id))[0]!;
    await expect(quoteRequest("user_owner_nool-and-knot", { requestId: id, ...quote })).rejects.toThrow("not found");
    await quoteRequest(SELLER, { requestId: id, ...quote });
    await expect(respondToQuote(OTHER.id, id, true)).rejects.toThrow("not found");
    await respondToQuote(CUSTOMER.id, id, true);
    expect(await requestsOfCustomer(CUSTOMER.id)).toMatchObject([{ status: "ACCEPTED", quote }]);
  });

  it("expire when nobody answers", async () => {
    await send();
    expect((await runAutomaticTasks(new Date(Date.now() + 15 * MS.day))).expiredRequests).toBe(1);
  });
});

describe("a person's own data", () => {
  it("can be downloaded, and holds nobody else's", async () => {
    const text = JSON.stringify(await exportMyData(CUSTOMER.id));
    expect(text).toContain("24 Temple Road");
    expect(text).toContain("Mayura Raksha");
    expect(text).not.toMatch(/tharindu|Matale/i);
  });

  it("is removed with the account, but only when nothing is on its way", async () => {
    const customer = { id: CUSTOMER.id, role: "CUSTOMER" as const };
    await expect(deleteMyAccount(customer)).rejects.toThrow("on their way");
    await expect(deleteMyAccount({ id: SELLER, role: "SELLER" })).rejects.toThrow("Close your shop");
    await expect(deleteMyAccount({ id: ADMIN, role: "ADMIN" })).rejects.toThrow("Admin accounts");

    await database().sellerOrder.updateMany({
      where: { order: { customerId: CUSTOMER.id } },
      data: { status: "COMPLETED", completedAt: new Date() },
    });
    await deleteMyAccount(customer);
    await deleteMyAccount({ id: OTHER.id, role: "CUSTOMER" });
    const db = database();
    const left = JSON.stringify(
      await Promise.all([
        db.user.findMany({ where: { id: { in: [CUSTOMER.id, OTHER.id] } } }),
        db.order.findMany({ where: { customerId: CUSTOMER.id } }),
        db.sellerApplication.findMany(),
        db.productQuestion.findMany({ where: { authorId: CUSTOMER.id } }),
        db.review.findMany({ where: { authorId: CUSTOMER.id } }),
      ]),
    );
    expect(left).not.toMatch(/Anushka Perera|Anushka P\.|Temple|0771234567|Tharindu|Kandy Road|0712345678/);
  });
});
