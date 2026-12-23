// @vitest-environment node
import * as marketplace from "@ceyliving/backend/marketplace";
import { expect, it, vi } from "vitest";
import { queryCatalogue, searchSuggestions, staticSlugParams } from "./catalogue";

vi.mock("@ceyliving/backend/marketplace", () => ({
  publicProducts: vi.fn(),
  publicShops: async () => [],
  listCategories: async () => [],
}));

type Item = Awaited<ReturnType<typeof marketplace.publicProducts>>[number];
const DAY = 86_400_000;
const items = Array.from({ length: 20 }, (_, i) => ({
  id: `prod_${String(i).padStart(2, "0")}`,
  slug: `bowl-${i}`,
  title: `Bowl ${i}`,
  description: "",
  materialNote: "",
  subcategory: "",
  tags: [],
  materials: [],
  styles: [],
  variants: [{ sku: "1", label: "One", priceCents: 1000 * (i % 4), stock: 1 }],
  publishedAt: new Date(Date.now() - i * DAY).toISOString().slice(0, 10),
})) as unknown as Item[];
vi.mocked(marketplace.publicProducts).mockResolvedValue(items);

it("Load more goes through every item once, in order", async () => {
  const all = (await queryCatalogue({ sort: "price_asc" })).items.map((p) => p.slug);
  const seen: string[] = [];
  let after: string | undefined;
  do {
    const page = await queryCatalogue({ sort: "price_asc", limit: 7 }, after);
    seen.push(...page.items.map((p) => p.slug));
    expect(page.total).toBe(20);
    after = page.next;
  } while (after);
  expect(seen).toEqual(all);
});

it("marks items as new for two weeks", async () => {
  const { items: newest } = await queryCatalogue({ sort: "newest" });
  expect(newest.filter((p) => p.isNew)).toHaveLength(15);
});

it("suggests items by name", async () => {
  expect(await searchSuggestions("bowl 17", 5)).toEqual([{ label: "Bowl 17", href: "/p/bowl-17", kind: "Product" }]);
});

it("gives Next.js a page to prepare on a site without items", () => {
  expect(staticSlugParams("productSlug", [])).toEqual([{ productSlug: "none-yet" }]);
});
