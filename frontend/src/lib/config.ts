// The website's settings. Read them from here; never repeat the numbers in components.

import { SHOP_STORY_MIN } from "@ceyliving/backend/rules";

/** The rules of the marketplace (prices, times, limits) are kept in backend/src/rules.ts. */
export * from "@ceyliving/backend/rules";

export const PAGE_SIZE = 12;
/** The public pages without a parameter, for the sitemap. */
export const PUBLIC_PAGES = ["/", "/shop", "/makers", "/heritage", "/custom", "/about", "/sell", "/help"] as const;
export const MAX_CART_QUANTITY = 20;

export const PRICE_CHIPS = [
  { label: "Under LKR 2,500", minPrice: undefined, maxPrice: 250000 },
  { label: "LKR 2,500 to 5,000", minPrice: 250000, maxPrice: 500000 },
  { label: "Over LKR 5,000", minPrice: 500000, maxPrice: undefined },
] as const;

export const SEARCH_SUGGESTION_LIMIT = 8;
export const SEARCH_DEBOUNCE_MS = 250;

// ---------- Accounts, selling and moderation ----------

/** Mute lengths offered to admins. */
export const MUTE_DAY_OPTIONS = [7, 30] as const;

export const TEXT_LIMITS = {
  questionMin: 10,
  questionMax: 500,
  answerMax: 1000,
  reviewMin: 10,
  reviewMax: 1000,
  replyMax: 1000,
  reasonMin: 10,
  reasonMax: 500,
  storyMin: SHOP_STORY_MIN,
  storyMax: 1000,
  reportDetailsMax: 500,
} as const;

/** What an upload may be. The photo is made smaller before it is sent. */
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
