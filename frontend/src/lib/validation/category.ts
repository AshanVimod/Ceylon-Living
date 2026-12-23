import { z } from "zod";
import { categorySlug, optionalText, text } from "./common";
import { photoInput } from "./photo";

export const MAX_SUBCATEGORIES = 12;

export const categorySchema = z.object({
  /** Empty for a new category. */
  slug: z.union([z.literal("").transform(() => undefined), categorySlug]).optional(),
  name: text("a name", 3, 40),
  group: z.enum(["TRADITIONAL", "MODERN"], { error: "Choose a group." }),
  blurb: text("a short description", 10, 140),
  sinhala: optionalText("the Sinhala name", 40),
  subcategories: z
    .string()
    .transform((s) => [
      ...new Set(
        s
          .split(",")
          .map((part) => part.trim())
          .filter(Boolean),
      ),
    ])
    .pipe(
      z
        .array(z.string().max(60, "Keep each subcategory under 60 characters."))
        .max(MAX_SUBCATEGORIES, `Add at most ${MAX_SUBCATEGORIES} subcategories.`),
    ),
  photo: photoInput,
});

export const categoryMoveSchema = z.object({ slug: categorySlug, direction: z.enum(["up", "down"]) });

export const categoryDeleteSchema = z.object({
  slug: categorySlug,
  moveTo: z.union([z.literal("").transform(() => undefined), categorySlug]).optional(),
});
