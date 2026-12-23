// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Session } from "@/services/session";

let session: Session | null = null;
vi.mock("@/services/session", () => ({ getSession: async () => session }));
vi.mock("@/services/applications", () => ({
  applicationsOf: async (id: string) => (id === "user_applicant" ? [{ status: "PENDING" }] : []),
}));
const { sellLinkTarget } = await import("./sell-link");

afterEach(() => (session = null));

const as = (id: string, role: "CUSTOMER" | "SELLER" | "ADMIN" = "CUSTOMER") =>
  (session = { user: { id, role } as Session["user"] });

describe("selling link in the header", () => {
  it("invites visitors and customers to open a shop", async () => {
    expect(await sellLinkTarget()).toEqual({ href: "/sell", label: "Open a shop" });
    as("user_customer");
    expect(await sellLinkTarget()).toEqual({ href: "/sell", label: "Open a shop" });
  });

  it("takes an applicant to their open application", async () => {
    as("user_applicant");
    expect(await sellLinkTarget()).toEqual({ href: "/sell/apply", label: "My shop application" });
  });

  it("lets a seller post a new item", async () => {
    as("user_seller", "SELLER");
    expect(await sellLinkTarget()).toEqual({ href: "/seller/products/new", label: "Post an item" });
  });

  it("is hidden for admins", async () => {
    as("user_admin", "ADMIN");
    expect(await sellLinkTarget()).toBeNull();
  });
});
