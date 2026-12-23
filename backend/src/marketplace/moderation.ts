import { changeRole, findPerson, lockAdmins, restrictPosting } from "../accounts/people";
import { database, newId, transaction, type Tx } from "../database/client";
import type { ContentStatus, Prisma, ReportStatus, ReportTargetType } from "../database/generated/client";
import { UserError } from "../errors";
import { AUTO_HIDE_REPORT_THRESHOLD, MS } from "../rules";
import { limitUse } from "../security/attempts";
import { assertChanged, assertMove, isDuplicate, type Flow } from "./flow";
import { audit, notify, notifyAdmins } from "./messages";
import { shopsToPay } from "./payouts";
import { plain } from "./rows";

// What people report, and what admins do about posts and people. Admins hide or delete posts but never edit them.

export type PostType = "REVIEW" | "QUESTION" | "ANSWER";
const POSTS: PostType[] = ["REVIEW", "QUESTION", "ANSWER"];
const WORD = { REVIEW: "review", QUESTION: "question", ANSWER: "answer" } as const;

const FLOW: Flow<ContentStatus> = { VISIBLE: ["HIDDEN", "DELETED"], HIDDEN: ["VISIBLE", "DELETED"] };
const HIDDEN_AUTOMATICALLY = "Hidden automatically";

interface Post {
  id: string;
  authorId: string;
  status: ContentStatus;
}

async function findPost(db: Tx, type: PostType, id: string): Promise<Post | null> {
  if (type === "REVIEW") return db.review.findUnique({ where: { id } });
  if (type === "QUESTION") return db.productQuestion.findUnique({ where: { id } });
  return db.productAnswer.findUnique({ where: { id } });
}

/** Changes a post's status. A deleted post also loses its text. */
async function setPostStatus(tx: Tx, type: PostType, post: Post, status: ContentStatus, reason: string | null) {
  const where = { id: post.id, status: post.status };
  const data = { status, statusReason: reason };
  const erased = status === "DELETED";
  if (type === "REVIEW")
    assertChanged(
      await tx.review.updateMany({
        where,
        data: { ...data, ...(erased && { comment: null, sellerReply: null, ceylivingReply: null }) },
      }),
    );
  else {
    const change = { where, data: { ...data, ...(erased && { body: "" }) } };
    assertChanged(
      type === "QUESTION" ? await tx.productQuestion.updateMany(change) : await tx.productAnswer.updateMany(change),
    );
  }
}

// ---------- Reports ----------

export interface ReportInput {
  targetType: ReportTargetType;
  targetId: string;
  reason: string;
  details?: string;
}

/** Anyone signed in may report something once. Several reports hide a post until an admin decides. */
export async function report(reporterId: string, input: ReportInput): Promise<{ hidden: boolean }> {
  const { targetType, targetId } = input;
  const db = database();
  const isPost = POSTS.find((t) => t === targetType);
  const isThere =
    targetType === "PRODUCT"
      ? (await db.product.count({ where: { id: targetId, status: "ACTIVE" } })) > 0
      : targetType === "SHOP"
        ? (await db.shop.count({ where: { id: targetId, status: "ACTIVE" } })) > 0
        : (await findPost(db, targetType, targetId))?.status === "VISIBLE";
  if (!isThere) throw new UserError("That content isn’t available any more.");
  await limitUse("report", reporterId);
  try {
    return await transaction(async (tx) => {
      await tx.report.create({ data: { ...input, id: newId("report"), reporterId } });
      if (!isPost) return { hidden: false };
      const open = await tx.report.count({ where: { targetType, targetId, status: "OPEN" } });
      const post = await findPost(tx, isPost, targetId);
      if (open < AUTO_HIDE_REPORT_THRESHOLD || post?.status !== "VISIBLE") return { hidden: false };
      const reason = `${HIDDEN_AUTOMATICALLY} after ${open} reports, until a moderator decides.`;
      await setPostStatus(tx, isPost, post, "HIDDEN", reason);
      await tellAuthor(tx, isPost, post, `Your ${WORD[isPost]} is hidden while a moderator reviews it`);
      await audit(tx, null, "content.hide", targetType, targetId, { reason, before: "VISIBLE", after: "HIDDEN" });
      return { hidden: true };
    });
  } catch (error) {
    if (isDuplicate(error)) throw new UserError("You’ve already reported this. We’ll look at it soon.");
    throw error;
  }
}

async function tellAuthor(tx: Tx, type: PostType, post: Post, title: string, reason?: string) {
  await notify(tx, post.authorId, {
    type: "content.moderated",
    title,
    href: type === "ANSWER" ? "/seller/questions" : type === "QUESTION" ? "/account/questions" : "/account/orders",
    email: {
      text: [...(reason ? [`Reason: ${reason}`] : []), "Please keep posts kind, honest and about the item."],
      label: "Open your account",
    },
  });
}

/** Reports of one status, newest first, each with what it is about. */
export async function listReports(status: ReportStatus) {
  const db = database();
  const rows = await db.report.findMany({
    where: { status },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    include: { reporter: { select: { name: true } } },
    take: 500,
  });
  const ids = (type: ReportTargetType) => ({
    where: { id: { in: rows.filter((r) => r.targetType === type).map((r) => r.targetId) } },
  });
  const [products, shops, reviews, questions, answers] = await Promise.all([
    db.product.findMany(ids("PRODUCT")),
    db.shop.findMany(ids("SHOP")),
    db.review.findMany(ids("REVIEW")),
    db.productQuestion.findMany(ids("QUESTION")),
    db.productAnswer.findMany(ids("ANSWER")),
  ]);
  const about = new Map<string, { text: string; href: string }>();
  for (const p of products) about.set(p.id, { text: `Item: ${p.title}`, href: `/admin/products?status=${p.status}` });
  for (const s of shops) about.set(s.id, { text: `Shop: ${s.name}`, href: `/admin/sellers/${s.id}` });
  const quote = (type: PostType, id: string, text: string | null) =>
    about.set(id, {
      text: `${type.charAt(0)}${WORD[type].slice(1)}: “${(text || "(erased)").slice(0, 160)}”`,
      href: `/admin/moderation?type=${type}&filter=reported`,
    });
  for (const r of reviews) quote("REVIEW", r.id, r.comment);
  for (const q of questions) quote("QUESTION", q.id, q.body);
  for (const a of answers) quote("ANSWER", a.id, a.body);
  return rows.map(({ reporter, ...row }) => ({
    ...plain(row),
    reporterName: reporter.name,
    about: about.get(row.targetId) ?? { text: "Something that is gone", href: undefined },
  }));
}

export async function closeReport(
  adminId: string,
  { reportId, status, reason }: { reportId: string; status: "RESOLVED" | "DISMISSED"; reason: string },
): Promise<void> {
  await transaction(async (tx) => {
    const { count } = await tx.report.updateMany({
      where: { id: reportId, status: "OPEN" },
      data: { status, resolution: reason, resolvedById: adminId },
    });
    if (!count) throw new UserError("This report is already closed.");
    await audit(tx, adminId, `report.${status.toLowerCase()}`, "REPORT", reportId, { reason });
  });
}

// ---------- Posts ----------

/** Admins hide, restore or delete posts, with a reason. */
export async function moderate(
  adminId: string,
  input: { targetType: PostType; targetId: string; action: "hide" | "restore" | "delete"; reason?: string },
): Promise<void> {
  const { targetType, targetId, action, reason } = input;
  await transaction(async (tx) => {
    const post = await findPost(tx, targetType, targetId);
    if (!post) throw new UserError("Post not found.");
    const to = ({ hide: "HIDDEN", restore: "VISIBLE", delete: "DELETED" } as const)[action];
    assertMove(FLOW, post.status, to, "post");
    await setPostStatus(tx, targetType, post, to, action === "restore" ? null : (reason ?? null));
    // Either way the open reports about it are answered. Otherwise a restored post would be hidden by the next one.
    await tx.report.updateMany({
      where: { targetType, targetId, status: "OPEN" },
      data: {
        status: to === "VISIBLE" ? "DISMISSED" : "RESOLVED",
        resolvedById: adminId,
        resolution: reason ? `${action}: ${reason}` : action,
      },
    });
    if (to !== "VISIBLE")
      await tellAuthor(
        tx,
        targetType,
        post,
        `A moderator ${to === "HIDDEN" ? "hid" : "deleted"} your ${WORD[targetType]}`,
        reason,
      );
    await audit(tx, adminId, `content.${action}`, targetType, targetId, { reason, before: post.status, after: to });
  });
}

/** Answers a question, or replies to a review, as the CeyLiving team. */
export async function officialReply(
  adminId: string,
  { targetType, targetId, body }: { targetType: "QUESTION" | "REVIEW"; targetId: string; body: string },
): Promise<void> {
  await transaction(async (tx) => {
    const where = { id: targetId, status: { not: "DELETED" as const } };
    if (targetType === "QUESTION") {
      const question = await tx.productQuestion.findFirst({ where, include: { product: true } });
      if (!question) throw new UserError("Question not found.");
      await tx.productAnswer.create({
        data: { id: newId("a"), questionId: targetId, authorId: adminId, authorRole: "ADMIN", body },
      });
      await notify(tx, question.authorId, {
        type: "question.answered",
        title: "CeyLiving answered your question",
        href: `/p/${question.product.slug}#q-${targetId}`,
      });
    } else {
      const { count } = await tx.review.updateMany({ where, data: { ceylivingReply: body } });
      if (!count) throw new UserError("Review not found.");
    }
    await audit(tx, adminId, "content.official_reply", targetType, targetId);
  });
}

export interface QueueFilter {
  type?: string;
  view?: string;
}

/** One list of reviews, questions and answers: most reported first, then newest. */
export async function moderationQueue({ type, view }: QueueFilter) {
  const db = database();
  const reports = await db.report.groupBy({
    by: ["targetType", "targetId"],
    where: { status: "OPEN", targetType: { in: POSTS } },
    _count: true,
  });
  const count = new Map(reports.map((r) => [`${r.targetType}:${r.targetId}`, r._count]));
  const status =
    view === "hidden" ? ("HIDDEN" as const) : view === "deleted" ? ("DELETED" as const) : { not: "DELETED" as const };
  const reported = reports.map((r) => r.targetId);
  const select = {
    // Reported posts are always in the list, however old they are.
    where: view === "reported" ? { id: { in: reported } } : { status },
    orderBy: { createdAt: "desc" as const },
    take: 300,
  };
  const wants = (t: PostType) => !type || type === "ALL" || type === t;
  const product = { select: { title: true, slug: true } };
  const [reviews, questions, answers] = await Promise.all([
    wants("REVIEW") ? db.review.findMany({ ...select, include: { product } }) : [],
    wants("QUESTION") ? db.productQuestion.findMany({ ...select, include: { product } }) : [],
    wants("ANSWER")
      ? db.productAnswer.findMany({
          ...select,
          include: { question: { include: { product } }, author: { select: { name: true } } },
        })
      : [],
  ]);
  const item = (
    postType: PostType,
    post: Pick<Prisma.ProductAnswerGetPayload<object>, "id" | "authorId" | "status" | "statusReason" | "createdAt">,
    text: string,
    authorName: string,
    about: { word: string; anchor: string; product: { title: string; slug: string } },
  ) => ({
    type: postType,
    id: post.id,
    text,
    authorId: post.authorId,
    authorName,
    status: post.status,
    statusReason: post.statusReason ?? undefined,
    createdAt: post.createdAt.toISOString(),
    openReports: count.get(`${postType}:${post.id}`) ?? 0,
    context: { title: `${about.word} ${about.product.title}`, href: `/p/${about.product.slug}#${about.anchor}` },
  });
  return [
    ...reviews.map((r) =>
      item("REVIEW", r, r.comment ?? `(${r.rating} stars, no comment)`, r.authorName, {
        word: "Review of",
        anchor: `review-${r.id}`,
        product: r.product,
      }),
    ),
    ...questions.map((q) =>
      item("QUESTION", q, q.body, q.authorName, { word: "Question on", anchor: `q-${q.id}`, product: q.product }),
    ),
    ...answers.map((a) =>
      item("ANSWER", a, a.body, a.authorRole === "ADMIN" ? "CeyLiving team" : a.author.name, {
        word: "Answer on",
        anchor: `q-${a.questionId}`,
        product: a.question.product,
      }),
    ),
  ].sort((a, b) => b.openReports - a.openReports || b.createdAt.localeCompare(a.createdAt));
}

// ---------- People ----------

export interface Restriction {
  userId: string;
  action: "mute" | "ban" | "lift";
  days?: number;
  reason?: string;
}

/** Stops someone from posting for a while or for good. They can still buy. */
export async function restrictPerson(adminId: string, { userId, action, days = 7, reason }: Restriction) {
  const person = await findPerson(userId);
  if (!person) throw new UserError("User not found.");
  if (person.role === "ADMIN") throw new UserError("Admins can’t mute or ban another admin or themselves.");
  const after = {
    postingRestriction: action === "lift" ? "NONE" : action === "ban" ? "BANNED" : "MUTED",
    mutedUntil: action === "mute" ? new Date(Date.now() + days * MS.day).toISOString() : undefined,
  } as const;
  await transaction(async (tx) => {
    await restrictPosting(userId, { ...after, restrictionReason: action === "lift" ? undefined : reason }, tx);
    await notify(tx, userId, {
      type: `user.${action}`,
      title: action === "lift" ? "You can post reviews and questions again" : "Your posting access has been limited",
      href: "/account",
      email: {
        text: [
          action === "lift"
            ? "Thank you for your patience."
            : action === "ban"
              ? "You can’t post reviews or questions any more. You can still shop as usual."
              : `You can’t post reviews or questions for ${days} days. You can still shop as usual.`,
          ...(reason ? [`Reason: ${reason}`] : []),
        ],
        label: "Open your account",
      },
    });
    await audit(tx, adminId, `user.${action}`, "USER", userId, {
      reason,
      before: { postingRestriction: person.postingRestriction, mutedUntil: person.mutedUntil },
      after,
    });
  });
}

/** Gives a customer admin access. */
export async function makeAdmin(adminId: string, userId: string, reason: string): Promise<void> {
  await transaction(async (tx) => {
    if (!(await changeRole(userId, "CUSTOMER", "ADMIN", tx)))
      throw new UserError("Only customers can be given admin access.");
    await notify(tx, userId, { type: "user.role", title: "Your account now has admin access", href: "/admin" });
    await audit(tx, adminId, "user.role_changed", "USER", userId, { reason, before: "CUSTOMER", after: "ADMIN" });
  });
}

/** Takes admin access away: the person is a customer again and is signed out everywhere. */
export async function removeAdmin(adminId: string, userId: string, reason: string): Promise<void> {
  await transaction(async (tx) => {
    // Admins act one after the other here, and only an admin who still is one may go on. So one always stays.
    if (!(await lockAdmins(tx)).includes(adminId)) throw new UserError("Only admins can do this.");
    if (userId === adminId) throw new UserError("You can’t take away your own access. Ask another admin.");
    if (!(await changeRole(userId, "ADMIN", "CUSTOMER", tx))) throw new UserError("This person isn’t an admin.");
    await notify(tx, userId, {
      type: "user.role",
      title: "Your account no longer has admin access",
      href: "/account",
      email: {
        text: [`Reason: ${reason}`, "You can still sign in and shop as a customer."],
        label: "Go to your account",
      },
    });
    const { name } = await tx.user.findUniqueOrThrow({ where: { id: userId } });
    await notifyAdmins(tx, {
      type: "user.role",
      title: `${name} is no longer an admin`,
      href: `/admin/users/${userId}`,
    });
    await audit(tx, adminId, "user.role_changed", "USER", userId, { reason, before: "ADMIN", after: "CUSTOMER" });
  });
}

/** What one person ordered, wrote and reported, for their page in the admin area. */
export async function activityOf(userId: string) {
  const db = database();
  const [orders, reviews, questions, reportsMade] = await Promise.all([
    db.order.count({ where: { customerId: userId } }),
    db.review.count({ where: { authorId: userId } }),
    db.productQuestion.count({ where: { authorId: userId } }),
    db.report.count({ where: { reporterId: userId } }),
  ]);
  return { orders, reviews, questions, reportsMade };
}

/** What is waiting for an admin. */
export async function adminCounts() {
  const db = database();
  const hidden = { where: { status: "HIDDEN" as const, statusReason: { startsWith: HIDDEN_AUTOMATICALLY } } };
  const [
    paymentsToCheck,
    refundsToSend,
    waitingShops,
    pendingApplications,
    pendingProducts,
    reported,
    newShopsThisWeek,
    ...autoHidden
  ] = await Promise.all([
    db.order.count({ where: { paymentStatus: "PENDING" } }),
    db.sellerOrder.count({ where: { status: "CANCELLED", order: { paidAt: { not: null } } } }),
    shopsToPay(),
    db.sellerApplication.count({ where: { status: "PENDING" } }),
    db.product.count({ where: { status: "PENDING_REVIEW" } }),
    db.report.groupBy({ by: ["targetType", "targetId"], where: { status: "OPEN" }, _count: true }),
    db.shop.count({ where: { createdAt: { gte: new Date(Date.now() - 7 * MS.day) } } }),
    db.review.count(hidden),
    db.productQuestion.count(hidden),
    db.productAnswer.count(hidden),
  ]);
  return {
    paymentsToCheck,
    refundsToSend,
    shopsToPay: waitingShops,
    pendingApplications,
    pendingProducts,
    openReports: reported.reduce((sum, r) => sum + r._count, 0),
    flaggedContent: reported.length,
    autoHidden: autoHidden.reduce((sum, n) => sum + n, 0),
    newShopsThisWeek,
    threshold: AUTO_HIDE_REPORT_THRESHOLD,
  };
}
