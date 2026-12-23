// The business rules of the marketplace, in one place. The website shows the same values (frontend/src/lib/config.ts).
// Safe for the browser: no secrets, and nothing is imported here.

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
export const MS = { hour: HOUR, day: DAY } as const;

// ---------- Money. Amounts are whole cents. ----------

/** What admins set on the Settings page. */
export interface Fees {
  /** CeyLiving's share of the item price, in hundredths of a percent: 1000 is 10%. */
  commissionRateBps: number;
  /** One flat delivery fee per shop, free when the items of that shop cost at least `freeShippingFromCents`. */
  shippingFeeCents: number;
  freeShippingFromCents: number;
}
/** The highest values the Settings page accepts, so a slip of the finger can't do much harm. */
export const FEE_LIMITS = {
  commissionRateBps: 5000,
  shippingFeeCents: 1_000_000,
  freeShippingFromCents: 100_000_000,
} as const;
/** Earnings become payable this many days after delivery. */
export const PAYOUT_HOLD_DAYS = 7;

export function shippingForSubtotal(subtotalCents: number, fees: Fees): number {
  return subtotalCents >= fees.freeShippingFromCents ? 0 : fees.shippingFeeCents;
}

/** The commission of one order, at the rate it was placed with. Delivery fees go to the seller in full. */
export function commissionFor(order: { subtotalCents: number; commissionRateBps: number }): number {
  return Math.round((order.subtotalCents * order.commissionRateBps) / 10_000);
}

// ---------- Orders ----------

/** Customers are asked to pay within this time. */
export const PAYMENT_WINDOW_HOURS = 24;
/** Extra time for staff to check slips that arrive late. Then an unpaid order is cancelled and its stock returned. */
export const PAYMENT_CHECK_HOURS = 24;
/** A maker must accept a paid order within this many days, or it is cancelled. */
export const SELLER_ACCEPT_DEADLINE_DAYS = 3;
/** A sent order the customer hasn't confirmed counts as delivered after this many days. */
export const AUTO_COMPLETE_DAYS = 7;
/** Days after delivery a seller can still see the buyer's address. */
export const BUYER_DATA_VISIBLE_DAYS = 30;

// ---------- Shops and posts ----------

/** Wait before a rejected applicant may apply again. */
export const REAPPLY_WAIT_DAYS = 30;
/** Approved items a shop needs before new items publish without review. */
export const APPROVED_ITEMS_FOR_AUTOPUBLISH = 3;
/** Shortest story a shop needs before it can open. */
export const SHOP_STORY_MIN = 50;
/** Days a review stays editable. */
export const REVIEW_EDIT_DAYS = 30;
/** This many open reports hide a post until an admin decides. */
export const AUTO_HIDE_REPORT_THRESHOLD = 3;
/** Open requests and unanswered quotes expire after this many days. */
export const CUSTOM_REQUEST_EXPIRY_DAYS = 14;

/** How often one person may do something. */
export const USE_LIMITS = {
  question: { max: 5, windowMs: HOUR },
  answer: { max: 30, windowMs: HOUR },
  review: { max: 5, windowMs: HOUR },
  report: { max: 10, windowMs: HOUR },
  vote: { max: 60, windowMs: HOUR },
  application: { max: 3, windowMs: DAY },
  customRequest: { max: 5, windowMs: DAY },
  photo: { max: 60, windowMs: HOUR },
  /** Typing the current password or an app code again on the account page. */
  passwordCheck: { max: 10, windowMs: HOUR / 4 },
  /** Downloading one's own data. */
  dataCopy: { max: 5, windowMs: HOUR },
  /** An admin looking at a seller's full account number. */
  bankDetails: { max: 60, windowMs: HOUR },
  /** Everything a signed-in person can do together, so no single action needs a limit to be safe. */
  anyAction: { max: 600, windowMs: HOUR },
  // Per visitor, because no account is needed. Unpaid orders hold stock, and many phones can share one address.
  order: { max: 20, windowMs: HOUR },
} as const;
/** How often one visitor may ask for listings and search suggestions in a minute. */
export const READS_PER_MINUTE = 240;
/** Orders a visitor can start in an hour before the "are you a person" check appears. */
export const ORDERS_BEFORE_CHECK = 3;
