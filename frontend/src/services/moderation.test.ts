// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockData } from "@/mocks/db";
import { buildSeed } from "@/mocks/seed";
import { people, resetPeople } from "../../test/fake-accounts";
import { decideApplicationAction } from "./application-actions";
import { changeRoleAction, moderateAction, resolveReportAction, restrictUserAction } from "./moderation-actions";
import { decideProductAction, decideShopAction } from "./shop-actions";

let viewer: string | null = null;
vi.mock("./session", () => ({
  currentUser: async () => people.get(viewer ?? "") ?? null,
}));
vi.mock("@ceyliving/backend/accounts", () => import("../../test/fake-accounts"));

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
};
const reason = "A clear reason for the record";

beforeEach(() => {
  Object.assign(mockData(), buildSeed(new Date()));
  resetPeople();
  viewer = "user_admin";
});

describe("admin decisions", () => {
  it("closes a report with the reason typed in the dialog", async () => {
    const report = {
      id: "report_test",
      reporterId: "user_customer",
      targetType: "PRODUCT" as const,
      targetId: mockData().products[0]!.id,
      reason: "Prohibited item",
      status: "OPEN" as const,
      createdAt: new Date().toISOString(),
    };
    mockData().reports.push(report);
    const result = await resolveReportAction(null, form({ reportId: report.id, status: "DISMISSED", reason }));
    expect(result.ok).toBe(true);
    expect(mockData().reports.find((r) => r.id === report.id)).toMatchObject({
      status: "DISMISSED",
      resolution: reason,
    });
  });

  it("are refused for everyone else", async () => {
    const d = mockData();
    const values = [
      () => decideShopAction(null, form({ shopId: d.shops[0]!.id, decision: "suspend", reason })),
      () => decideProductAction(null, form({ productId: d.products[0]!.id, decision: "remove", reason })),
      () => decideApplicationAction(null, form({ applicationId: d.applications[0]!.id, decision: "approve" })),
      () => moderateAction(null, form({ targetType: "REVIEW", targetId: d.reviews[0]!.id, action: "hide", reason })),
      () => restrictUserAction(null, form({ userId: "user_customer", action: "ban", reason })),
      () => changeRoleAction(null, form({ userId: "user_customer", role: "ADMIN", reason })),
    ];
    const state = () => JSON.stringify([d, [...people]]);
    const before = state();
    for (viewer of ["user_customer", "user_seller", null])
      for (const run of values)
        expect(await run()).toMatchObject({ ok: false, message: expect.stringMatching(/admins|Sign in/) });
    expect(state()).toBe(before);
  });
});
