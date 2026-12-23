import "server-only";
import { listPeople } from "@ceyliving/backend/accounts";
import { AUTO_HIDE_REPORT_THRESHOLD } from "@/lib/config";
import { daysSince } from "@/lib/format";
import type { ContentStatus, ProductAnswer, ProductQuestion, Report, Review } from "@/lib/types";
import { mockData } from "@/mocks/db";

// Reviews, questions, answers and reports, for the pages of their authors, sellers and admins.

const newestFirst = (a: { createdAt: string }, b: { createdAt: string }) => b.createdAt.localeCompare(a.createdAt);

export async function reviewsByAuthor(userId: string): Promise<Review[]> {
  return mockData()
    .reviews.filter((r) => r.authorId === userId)
    .sort(newestFirst);
}

export async function reviewsOfShop(shopId: string): Promise<Review[]> {
  return mockData()
    .reviews.filter((r) => r.shopId === shopId)
    .sort(newestFirst);
}

export async function questionsByAuthor(userId: string): Promise<ProductQuestion[]> {
  return mockData()
    .questions.filter((q) => q.authorId === userId)
    .sort(newestFirst);
}

export async function questionsOfShop(shopId: string): Promise<ProductQuestion[]> {
  return mockData()
    .questions.filter((q) => q.shopId === shopId)
    .sort(newestFirst);
}

export async function listAnswers(): Promise<ProductAnswer[]> {
  return mockData().answers;
}

export async function listReviews(): Promise<Review[]> {
  return mockData().reviews;
}

export async function listQuestions(): Promise<ProductQuestion[]> {
  return mockData().questions;
}

export async function listReports(): Promise<Report[]> {
  return mockData().reports.toSorted(newestFirst);
}

/** What one person ordered, wrote and reported, for their page in the admin area. */
export async function activityOf(userId: string) {
  const d = mockData();
  return {
    orders: d.orders.filter((o) => o.customerId === userId).length,
    reviews: d.reviews.filter((r) => r.authorId === userId).length,
    questions: d.questions.filter((q) => q.authorId === userId).length,
    reportsMade: d.reports.filter((r) => r.reporterId === userId).length,
  };
}

/** What is waiting for an admin. */
export async function adminCounts() {
  const d = mockData();
  const open = d.reports.filter((r) => r.status === "OPEN");
  const posts = [...d.reviews, ...d.questions, ...d.answers];
  return {
    paymentsToCheck: d.orders.filter((o) => o.paymentStatus === "PENDING").length,
    pendingApplications: d.applications.filter((a) => a.status === "PENDING").length,
    pendingProducts: d.products.filter((p) => p.status === "PENDING_REVIEW").length,
    openReports: open.length,
    flaggedContent: new Set(open.map((r) => `${r.targetType}:${r.targetId}`)).size,
    autoHidden: posts.filter((p) => p.status === "HIDDEN" && p.statusReason?.startsWith("Hidden automatically")).length,
    newShopsThisWeek: d.shops.filter((s) => daysSince(s.createdAt) <= 7).length,
    threshold: AUTO_HIDE_REPORT_THRESHOLD,
  };
}

export async function adminWaitingTotal(): Promise<number> {
  const c = await adminCounts();
  return c.paymentsToCheck + c.pendingApplications + c.pendingProducts + c.openReports;
}

export interface QueueItem {
  type: "REVIEW" | "QUESTION" | "ANSWER";
  id: string;
  text: string;
  authorId: string;
  authorName: string;
  status: ContentStatus;
  statusReason?: string;
  createdAt: string;
  openReports: number;
  context: { title: string; href?: string };
}

/** One list of reviews, questions and answers: most reported first, then newest. */
export async function moderationQueue(filter: { type?: string; view?: string }): Promise<QueueItem[]> {
  const users = new Map((await listPeople()).map((u) => [u.id, u.name]));
  const { products, reviews, questions, answers, reports } = mockData();
  const item = (
    type: QueueItem["type"],
    post: Pick<QueueItem, "id" | "authorId" | "status" | "statusReason" | "createdAt">,
    text: string,
    authorName: string,
    about: { word: string; productId?: string; anchor: string },
  ): QueueItem => {
    const product = products.find((p) => p.id === about.productId);
    const { id, authorId, status, statusReason, createdAt } = post;
    return {
      type,
      id,
      text,
      authorId,
      authorName,
      status,
      statusReason,
      createdAt,
      openReports: reports.filter((r) => r.targetType === type && r.targetId === id && r.status === "OPEN").length,
      context: {
        title: `${about.word} ${product?.title ?? "an item"}`,
        href: product ? `/p/${product.slug}#${about.anchor}` : undefined,
      },
    };
  };
  const queue = [
    ...reviews.map((r) =>
      item("REVIEW", r, r.comment ?? `(${r.rating} stars, no comment)`, r.authorName, {
        word: "Review of",
        productId: r.productId,
        anchor: `review-${r.id}`,
      }),
    ),
    ...questions.map((q) =>
      item("QUESTION", q, q.body, q.authorName, { word: "Question on", productId: q.productId, anchor: `q-${q.id}` }),
    ),
    ...answers.map((a) => {
      const author = a.authorRole === "ADMIN" ? "CeyLiving team" : users.get(a.authorId);
      const productId = questions.find((q) => q.id === a.questionId)?.productId;
      return item("ANSWER", a, a.body, author ?? "Unknown", {
        word: "Answer on",
        productId,
        anchor: `q-${a.questionId}`,
      });
    }),
  ];
  return queue
    .filter((i) => !filter.type || filter.type === "ALL" || i.type === filter.type)
    .filter((i) => {
      if (filter.view === "reported") return i.openReports > 0;
      if (filter.view === "hidden") return i.status === "HIDDEN";
      if (filter.view === "deleted") return i.status === "DELETED";
      return i.status !== "DELETED";
    })
    .sort((a, b) => b.openReports - a.openReports || newestFirst(a, b));
}
