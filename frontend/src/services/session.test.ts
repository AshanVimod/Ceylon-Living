// @vitest-environment node
import type { SignedInPerson } from "@ceyliving/backend/accounts";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockPhotos } from "@/mocks/db";
import { people } from "../../test/fake-accounts";
import { requireActor, requireAdmin, requireSignedIn } from "./action-helpers";
import { photoResponse } from "./photos";
import { browser, requireRole, safeNextPath } from "./session";

// What the website does with the person the backend says is signed in. The backend tests signing in itself.

let viewer: SignedInPerson | null = null;
const request = new Headers({ cookie: "theme=light; ceyliving.session_token=old" });
const jar = new Map<string, string>();
vi.mock("@ceyliving/backend/accounts", async () => ({
  ...(await import("../../test/fake-accounts")),
  signedInPerson: async () => viewer,
}));
vi.mock("next/headers", () => ({
  headers: async () => request,
  cookies: async () => ({ set: (name: string, value: string) => jar.set(name, value) }),
}));
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));

const as = (id: string, needsTwoStep?: boolean) => (viewer = { ...people.get(id)!, needsTwoStep });
beforeEach(() => (viewer = null));

describe("seller and admin pages", () => {
  it("send visitors to sign in, and others to their own account", async () => {
    await expect(requireRole(["ADMIN"], "/admin")).rejects.toThrow("redirect:/signin?next=%2Fadmin");
    as("user_seller");
    await expect(requireRole(["ADMIN"], "/admin")).rejects.toThrow("redirect:/account");
  });

  it("open only after two steps", async () => {
    as("user_admin", true);
    await expect(requireRole(["ADMIN"], "/admin")).rejects.toThrow("redirect:/account/two-step?next=%2Fadmin");
    as("user_admin");
    await expect(requireRole(["ADMIN"], "/admin")).resolves.toMatchObject({ id: "user_admin" });
  });
});

describe("a seller or admin who skipped the second step", () => {
  it("can change nothing but their own sign-in settings", async () => {
    as("user_admin", true);
    await expect(requireAdmin()).rejects.toThrow("Set up two-step sign-in first");
    await expect(requireActor()).rejects.toThrow("Set up two-step sign-in first");
    await expect(requireSignedIn()).resolves.toMatchObject({ id: "user_admin" });
  });

  it("can't open an applicant's private photos", () => {
    mockPhotos().set("upl_1", { ownerId: "user_customer", purpose: "APPLICATION_PHOTO", bytes: new Uint8Array([1]) });
    expect(photoResponse("upl_1", as("user_admin", true)).status).toBe(404);
    expect(photoResponse("upl_1", as("user_admin")).status).toBe(200);
    expect(photoResponse("upl_1", as("user_applicant")).status).toBe(404);
  });
});

it("shows the backend a new session cookie within the same request", async () => {
  await browser.setCookies([{ name: "ceyliving.session_token", value: "new.a+b=" }]);
  expect(jar.get("ceyliving.session_token")).toBe("new.a+b=");
  expect((await browser.headers()).get("cookie")).toBe("theme=light; ceyliving.session_token=new.a%2Bb%3D");
});

it("never leads to another site after signing in", () => {
  for (const bad of ["https://evil.example", "//evil.example", "/\\evil.example", "/ evil", undefined])
    expect(safeNextPath(bad)).toBe("/account");
  expect(safeNextPath("/seller/orders?view=new")).toBe("/seller/orders?view=new");
});
