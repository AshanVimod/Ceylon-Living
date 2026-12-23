// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Session } from "@/services/session";
import { people } from "../../../test/fake-accounts";

let session: Session | null = null;
vi.mock("@/services/session", () => ({ getSession: async () => session }));
const { sellLinkTarget } = await import("./sell-link");

afterEach(() => (session = null));

const as = (id: string) => (session = { user: people.get(id)! });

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
    as("user_seller");
    expect(await sellLinkTarget()).toEqual({ href: "/seller/products/new", label: "Post an item" });
  });

  it("is hidden for admins", async () => {
    as("user_admin");
    expect(await sellLinkTarget()).toBeNull();
  });
});
