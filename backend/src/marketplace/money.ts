const lkr = new Intl.NumberFormat("en-LK", {
  style: "currency",
  currency: "LKR",
  currencyDisplay: "code",
  maximumFractionDigits: 0,
});

/** Cents as text, for messages: 1850000 becomes "LKR 18,500". */
export const rupees = (cents: number) => lkr.format(cents / 100).replace(/\u00a0/g, " ");
