import { AUTO_COMPLETE_DAYS, MS, PAYMENT_WINDOW_HOURS } from "../rules";
import { cancelUnpaid, unpaidOrderIds } from "./checkout";
import { cancelUnaccepted, completeOldDispatches } from "./orders";
import { removeUnusedPhotos } from "./photos";
import { expireRequests } from "./requests";

// What the site does by itself. The worker runs it every few minutes. Running it twice, or in two workers at once,
// changes nothing extra: every step only changes rows that are still waiting for it.

export async function runAutomaticTasks(now = new Date()) {
  let unpaid = 0;
  for (const id of await unpaidOrderIds(now))
    if (await cancelUnpaid(id, null, `Not paid within ${PAYMENT_WINDOW_HOURS} hours.`)) unpaid++;
  return {
    unpaid,
    unaccepted: await cancelUnaccepted(now),
    completed: await completeOldDispatches(new Date(now.getTime() - AUTO_COMPLETE_DAYS * MS.day)),
    expiredRequests: await expireRequests(now),
    unusedPhotos: await removeUnusedPhotos(now),
  };
}
