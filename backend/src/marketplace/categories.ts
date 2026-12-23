import { database, transaction, type Tx } from "../database/client";
import type { CategoryGroup, Prisma } from "../database/generated/client";
import { UserError } from "../errors";
import { isDuplicate } from "./flow";
import { audit } from "./messages";
import { assertPhotosUsable } from "./photos";
import { plain } from "./rows";
import { uniqueSlug } from "./shops";

// The categories of the site. Admins add, change, order and delete them.

/** Traditional crafts first, then modern design, each in the order an admin chose. */
const inOrder = [{ group: "asc" as const }, { position: "asc" as const }, { slug: "asc" as const }];

export interface Category {
  /** Part of page addresses, so it never changes. */
  slug: string;
  name: string;
  group: CategoryGroup;
  blurb: string;
  subcategories: string[];
  photo: { id: string; alt: string };
  /** Name in Sinhala, shown only where we are sure of the term. */
  sinhala?: string;
}

function toCategory(row: Prisma.CategoryGetPayload<object>): Category {
  const { photoId, photoAlt, slug, name, group, blurb, subcategories, sinhala } = plain(row);
  return { slug, name, group, blurb, subcategories, sinhala, photo: { id: photoId, alt: photoAlt } };
}

export async function listCategories(): Promise<Category[]> {
  return (await database().category.findMany({ orderBy: inOrder })).map(toCategory);
}

/** Every category with the number of its items, whatever their status. */
export async function categoriesWithCounts(): Promise<(Category & { items: number })[]> {
  const rows = await database().category.findMany({
    orderBy: inOrder,
    include: { _count: { select: { products: true } } },
  });
  return rows.map((row) => ({ ...toCategory(row), items: row._count.products }));
}

/** Throws unless all of these categories exist. An admin may have deleted one while a form was open. */
export async function assertCategories(tx: Tx, slugs: string[], field: string): Promise<void> {
  // The lock keeps them from being deleted until the item or application is saved.
  const found = await tx.$queryRaw<unknown[]>`
    SELECT slug FROM categories WHERE slug = ANY (${slugs}) ORDER BY slug FOR KEY SHARE`;
  if (found.length !== new Set(slugs).size)
    throw new UserError("Some details need fixing. They’re marked below.", {
      [field]: "This category isn’t there any more. Reload the page and choose another one.",
    });
}

/** Adds a category, or changes the one with this address. */
export async function saveCategory(adminId: string, { slug, ...input }: Omit<Category, "slug"> & { slug?: string }) {
  try {
    await transaction(async (tx) => {
      const rows = await lockCategories(tx);
      const existing = rows.find((c) => c.slug === slug);
      if (slug && !existing) throw new UserError("Category not found.");
      const { photo, ...fields } = input;
      const isTaken = (c: Category) => c.slug !== slug && c.name.toLowerCase() === input.name.toLowerCase();
      if (rows.some(isTaken)) throw nameTaken();
      await assertPhotosUsable(tx, adminId, "CATEGORY_PHOTO", [photo.id], existing && [existing.photo.id]);
      const data = { ...fields, sinhala: input.sinhala ?? null, photoId: photo.id, photoAlt: photo.alt };
      const id =
        slug ?? (await uniqueSlug(input.name, async (s) => RESERVED.includes(s) || rows.some((c) => c.slug === s)));
      if (!existing) await tx.category.create({ data: { ...data, slug: id, position: LAST } });
      else
        await tx.category.update({
          where: { slug: id },
          data: { ...data, ...(input.group !== existing.group && { position: LAST }) },
        });
      await renumber(tx);
      await audit(tx, adminId, existing ? "category.changed" : "category.added", "CATEGORY", id, {
        before: existing,
        after: { ...input, slug: id },
      });
    });
  } catch (error) {
    if (isDuplicate(error)) throw nameTaken();
    throw error;
  }
}

/** Moves a category one place up or down in its group. At the end of the list nothing changes. */
export async function moveCategory(adminId: string, slug: string, direction: "up" | "down"): Promise<void> {
  await transaction(async (tx) => {
    const rows = await lockCategories(tx);
    const from = rows.findIndex((c) => c.slug === slug);
    if (from < 0) throw new UserError("Category not found.");
    const to = direction === "up" ? from - 1 : from + 1;
    if (rows[to]?.group !== rows[from]!.group) return;
    await tx.category.update({ where: { slug }, data: { position: to } });
    await tx.category.update({ where: { slug: rows[to].slug }, data: { position: from } });
    await audit(tx, adminId, "category.moved", "CATEGORY", slug, { after: direction });
  });
}

/** Deletes a category. Its items move to another one first. Returns its name. */
export async function deleteCategory(adminId: string, slug: string, moveTo?: string): Promise<string> {
  return transaction(async (tx) => {
    const rows = await lockCategories(tx);
    const category = rows.find((c) => c.slug === slug);
    if (!category) throw new UserError("Category not found.");
    if (rows.length === 1) throw new UserError("The site needs at least one category.");
    const items = await tx.product.count({ where: { categorySlug: slug } });
    const target = rows.find((c) => c.slug === moveTo && c.slug !== slug);
    if (items && !target)
      throw new UserError("Some details need fixing. They’re marked below.", {
        moveTo: "Choose where its items go.",
      });
    // The subcategory belonged to the old category.
    if (target)
      await tx.product.updateMany({
        where: { categorySlug: slug },
        data: { categorySlug: target.slug, subcategory: "" },
      });
    await tx.category.delete({ where: { slug } });
    await renumber(tx);
    await audit(tx, adminId, "category.deleted", "CATEGORY", slug, {
      before: category,
      after: items ? `${items} items moved to ${target!.name}` : undefined,
    });
    return category.name;
  });
}

const LAST = 1_000_000;
/** The admin page that adds a category has this address. */
const RESERVED = ["new"];
const nameTaken = () =>
  new UserError("Some details need fixing. They’re marked below.", { name: "Another category has this name." });

/** Positions are places in the whole list. One admin at a time changes them. */
async function lockCategories(tx: Tx): Promise<Category[]> {
  await tx.$queryRaw`SELECT slug FROM categories ORDER BY slug FOR UPDATE`;
  await renumber(tx);
  return (await tx.category.findMany({ orderBy: inOrder })).map(toCategory);
}

async function renumber(tx: Tx): Promise<void> {
  const rows = await tx.category.findMany({ orderBy: inOrder });
  for (const [position, row] of rows.entries())
    if (row.position !== position) await tx.category.update({ where: { slug: row.slug }, data: { position } });
}
