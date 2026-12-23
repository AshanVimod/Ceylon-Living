// The people of the sample data, for development and tests. The sample shops and orders use these ids.
// They have no password: choose one on the sign-in page. The email addresses don't exist.

const DAY = 86_400_000;

/** Shop, and the name of its owner. */
const SHOP_OWNERS = {
  "galle-beeralu-studio": "Nimali Fernando",
  "kandy-batik-house": "Sanduni Rathnayake",
  "dumbara-weavers": "Wasantha Bandara",
  "molagoda-clay": "Priyanka Senanayake",
  "rata-studio": "Dilshan Jayawardena",
  "nool-and-knot": "Ishara Peiris",
  "mihiri-jewellery": "Mihiri Gunawardena",
  "hide-and-thread": "Kasun Herath",
};

/** People who wrote the sample reviews, in the order of their ids. */
const REVIEWERS = [
  "Tom H.",
  "Ishan R.",
  "Dinusha K.",
  "Shalini W.",
  "Maya L.",
  "Ruvini A.",
  "Hashini D.",
  "Ravi S.",
  "Nadeesha F.",
  "Kavindu J.",
];

/** The people the site can be viewed as during development (sign-in page). */
export const DEMO_ACCOUNTS = [
  { id: "user_customer", label: "Customer", note: "Has orders, one ready to review" },
  { id: "user_applicant", label: "Applicant", note: "Shop application pending" },
  { id: "user_seller", label: "Seller", note: "Ambalangoda Mask House, active" },
  { id: "user_seller_suspended", label: "Seller (suspended)", note: "Pol Katu Lanka, suspended" },
  { id: "user_admin", label: "Admin", note: "Reviews applications and content" },
] as const;

export function samplePeople(now: Date) {
  const person = (
    id: string,
    name: string,
    email: string,
    role: "CUSTOMER" | "SELLER" | "ADMIN",
    more: {
      phone?: string;
      daysAgo?: number;
      postingRestriction?: "MUTED";
      mutedUntil?: Date;
      restrictionReason?: string;
    } = {},
  ) => {
    const { daysAgo = 400, ...rest } = more;
    const createdAt = new Date(now.getTime() - daysAgo * DAY);
    return { id, name, email, role, emailVerified: true, postingRestriction: "NONE" as const, createdAt, ...rest };
  };
  return [
    person("user_customer", "Anushka Perera", "anushka@example.lk", "CUSTOMER", { phone: "0771234567" }),
    person("user_applicant", "Tharindu Silva", "tharindu@example.lk", "CUSTOMER", { phone: "0712345678", daysAgo: 40 }),
    person("user_seller", "Ruwan Wijesuriya", "ruwan@example.lk", "SELLER", { phone: "0779876543" }),
    person("user_seller_suspended", "Chaminda Silva", "chaminda@example.lk", "SELLER"),
    person("user_admin", "Dilani Fernando", "dilani@ceyliving.example", "ADMIN"),
    person("user_muted", "Nuwan Jayasinghe", "nuwan@example.lk", "CUSTOMER", {
      postingRestriction: "MUTED",
      mutedUntil: new Date(now.getTime() + 7 * DAY),
      restrictionReason: "Posted the same promotional message on many items.",
    }),
    ...Object.entries(SHOP_OWNERS).map(([shop, name]) =>
      person(`user_owner_${shop}`, name, `${name.toLowerCase().replace(" ", ".")}@example.lk`, "SELLER", {
        daysAgo: 300,
      }),
    ),
    ...REVIEWERS.map((name, i) =>
      person(`user_reviewer_${i + 1}`, name, `user_reviewer_${i + 1}@example.lk`, "CUSTOMER", { daysAgo: 200 }),
    ),
  ];
}

export const sampleAddresses = [
  {
    id: "addr_home",
    userId: "user_customer",
    label: "Home",
    recipientName: "Anushka Perera",
    line1: "24 Temple Road",
    city: "Nugegoda",
    district: "Colombo",
    postalCode: "10250",
    phone: "0771234567",
  },
];
