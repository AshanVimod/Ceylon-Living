/** The five people the demo can be viewed as. They exist in the sample data (seed.ts). */
export const DEMO_ACCOUNTS = [
  { id: "user_customer", label: "Customer", note: "Has orders, one ready to review" },
  { id: "user_applicant", label: "Applicant", note: "Shop application pending" },
  { id: "user_seller", label: "Seller", note: "Ambalangoda Mask House, active" },
  { id: "user_seller_suspended", label: "Seller (suspended)", note: "Pol Katu Lanka, suspended" },
  { id: "user_admin", label: "Admin", note: "Reviews applications and content" },
] as const;
