import "server-only";
import { adminCounts } from "@ceyliving/backend/marketplace";

// Reviews, questions, answers and reports, for the pages of their authors, sellers and admins.
export {
  activityOf,
  adminCounts,
  answersOfQuestions,
  listReports,
  moderationQueue,
  questionsByAuthor,
  questionsOfShop,
  reviewsByAuthor,
  reviewsOfShop,
} from "@ceyliving/backend/marketplace";

export async function adminWaitingTotal(): Promise<number> {
  const c = await adminCounts();
  return c.paymentsToCheck + c.refundsToSend + c.shopsToPay + c.pendingApplications + c.pendingProducts + c.openReports;
}
