"use server";

import * as marketplace from "@ceyliving/backend/marketplace";
import { refresh, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionResult, ActionState } from "@/lib/action-result";
import { categoryDeleteSchema, categoryMoveSchema, categorySchema } from "@/lib/validation/category";
import { formToObject, parseInput, requireAdmin, runAction } from "./action-helpers";
import { CATALOGUE_TAG } from "./catalogue-tag";

// Admins change the categories. Every page that shows them is refreshed at once.

export async function saveCategoryAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireAdmin();
    const raw = formToObject(form);
    const input = parseInput(categorySchema, { ...raw, photo: { id: raw["photo.id"], alt: raw["photo.alt"] } });
    await marketplace.saveCategory(admin.id, input);
    updateTag(CATALOGUE_TAG);
    if (!input.slug) redirect("/admin/categories");
    refresh();
    return { ok: true, message: "Category saved." };
  });
}

export async function moveCategoryAction(form: FormData): Promise<void> {
  const admin = await requireAdmin();
  const { slug, direction } = parseInput(categoryMoveSchema, formToObject(form));
  await marketplace.moveCategory(admin.id, slug, direction);
  updateTag(CATALOGUE_TAG);
  refresh();
}

export async function deleteCategoryAction(_: ActionState, form: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireAdmin();
    const { slug, moveTo } = parseInput(categoryDeleteSchema, formToObject(form));
    const name = await marketplace.deleteCategory(admin.id, slug, moveTo);
    updateTag(CATALOGUE_TAG);
    refresh();
    return { ok: true, message: `“${name}” deleted.` };
  });
}
