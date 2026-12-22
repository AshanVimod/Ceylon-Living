// @vitest-environment node
import { expect, it } from "vitest";
import { mockData } from "@/mocks/db";
import { getPublicProduct, publicShops, queryCatalogue, searchSuggestions } from "./catalogue";

it("never shows a suspended shop or its items", async () => {
  const suspended = mockData().shops.find((s) => s.status === "SUSPENDED")!;
  const hidden = mockData().products.filter((p) => p.shopSlug === suspended.slug);
  expect(hidden.length).toBeGreaterThan(0);

  expect((await publicShops()).map((s) => s.slug)).not.toContain(suspended.slug);
  expect((await queryCatalogue({})).items.map((p) => p.shopSlug)).not.toContain(suspended.slug);
  expect(await getPublicProduct(hidden[0]!.slug)).toBeUndefined();
  const links = (await searchSuggestions(suspended.name, 50)).map((s) => s.href);
  expect(links).not.toContain(`/shop/${suspended.slug}`);
  expect(links).not.toContain(`/p/${hidden[0]!.slug}`);
});
