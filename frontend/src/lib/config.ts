// Business settings. Read them from here; never repeat the numbers in components.

export const SHIPPING_FEE_PER_SHOP_CENTS = 45000;
export const FREE_SHIPPING_THRESHOLD_CENTS = 1500000;
export const COMMISSION_RATE_BPS = 1000;
export const PAGE_SIZE = 12;
/** The public pages without a parameter, for the sitemap. */
export const PUBLIC_PAGES = ["/", "/shop", "/makers", "/heritage", "/custom", "/about", "/sell", "/help"] as const;
export const MAX_CART_QUANTITY = 20;
/** An unpaid order is cancelled and its stock returned this long after checkout. */
export const PAYMENT_WINDOW_MINUTES = 30;
/** A maker must accept a paid order within this many days, or it is cancelled (set when the order is paid). */
export const SELLER_ACCEPT_DEADLINE_DAYS = 3;
/** The result page re-reads a pending payment this often, for at most this long. */
export const PAYMENT_RESULT_POLL = { everyMs: 2_000, forMs: 20_000 } as const;

export const PRICE_CHIPS = [
  { label: "Under LKR 2,500", minPrice: undefined, maxPrice: 250000 },
  { label: "LKR 2,500 to 5,000", minPrice: 250000, maxPrice: 500000 },
  { label: "Over LKR 5,000", minPrice: 500000, maxPrice: undefined },
] as const;

export const SEARCH_SUGGESTION_LIMIT = 8;
export const SEARCH_DEBOUNCE_MS = 250;

// ---------- Accounts, selling and moderation ----------

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** Wait before a rejected applicant may apply again. */
export const REAPPLY_WAIT_DAYS = 30;
/** Approved items a shop needs before new items publish without review. */
export const APPROVED_ITEMS_FOR_AUTOPUBLISH = 3;
/** Days a review stays editable. */
export const REVIEW_EDIT_DAYS = 30;
/** Open reports that hide content until an admin decides. */
export const AUTO_HIDE_REPORT_THRESHOLD = 3;
/** Mute lengths offered to admins. */
export const MUTE_DAY_OPTIONS = [7, 30] as const;
/** Days after completion a seller can still see the buyer's address. */
export const BUYER_DATA_VISIBLE_DAYS = 30;

/** Posting limits per user, checked in the service layer. */
export const RATE_LIMITS = {
  question: { max: 5, windowMs: HOUR_MS },
  answer: { max: 30, windowMs: HOUR_MS },
  review: { max: 5, windowMs: HOUR_MS },
  reply: { max: 30, windowMs: HOUR_MS },
  report: { max: 10, windowMs: HOUR_MS },
  application: { max: 3, windowMs: DAY_MS },
  customRequest: { max: 5, windowMs: DAY_MS },
  vote: { max: 60, windowMs: HOUR_MS },
  // Build spec 9.1: checkout is limited to 10 a minute per user.
  checkout: { max: 10, windowMs: 60_000 },
  // Revealing bank details: per admin, and failed attempts (a wrong password or a refused role) per person.
  payoutReveal: { max: 60, windowMs: HOUR_MS },
  payoutRevealFailure: { max: 5, windowMs: 15 * 60_000 },
  // Upload addresses, 30 an hour per user.
  upload: { max: 30, windowMs: HOUR_MS },
} as const;

export const TEXT_LIMITS = {
  questionMin: 10,
  questionMax: 500,
  answerMax: 1000,
  reviewMin: 10,
  reviewMax: 1000,
  replyMax: 1000,
  reasonMin: 10,
  reasonMax: 500,
  storyMin: 50,
  storyMax: 1000,
  reportDetailsMax: 500,
} as const;

/** What an upload may be. The worker checks the real file against the same limits. */
export const UPLOAD_LIMITS = {
  types: ["image/jpeg", "image/png", "image/webp"] as const,
  maxBytes: 8 * 1024 * 1024,
  /** Shortest and longest side, in pixels. */
  minSide: 300,
  maxSide: 12_000,
  maxPixels: 40_000_000,
  /** Photos of their work an applicant adds. */
  applicationMin: 3,
  applicationMax: 6,
};

export const PRODUCT_LIMITS = {
  titleMin: 5,
  titleMax: 120,
  descriptionMin: 50,
  descriptionMax: 4000,
  maxImages: 8,
  maxVariants: 10,
  maxCustomFields: 5,
  customFieldMaxLength: 200,
  priceMinCents: 100,
  priceMaxCents: 10_000_000,
  stockMax: 9_999,
  processingDaysMax: 90,
} as const;

export const SHOP_SLUG = {
  min: 3,
  max: 60,
  reserved: ["admin", "seller", "account", "api", "new", "sell", "shop"],
} as const;

/** Earnings become payable this many days after delivery. */
export const PAYOUT_HOLD_DAYS = 7;
/** A dispatched order the customer hasn't confirmed completes on its own this many days after dispatch. */
export const AUTO_COMPLETE_DAYS = 7;
/** Open requests and unanswered quotes expire after this many days. */
export const CUSTOM_REQUEST_EXPIRY_DAYS = 14;

export const MS = { hour: HOUR_MS, day: DAY_MS } as const;
