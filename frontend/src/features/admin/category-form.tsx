"use client";

import { useState } from "react";
import { ActionForm, FormInput, FormSelect, FormTextArea, useFieldError } from "@/components/forms/action-form";
import { ConfirmAction } from "@/components/forms/confirm-action";
import { PhotoUpload } from "@/components/forms/photo-upload";
import type { Category } from "@/lib/types";
import { deleteCategoryAction, saveCategoryAction } from "@/services/category-actions";

/** Adds a category, or changes one. Its address stays the same when the name changes. */
export function CategoryForm({ category }: { category?: Category }) {
  return (
    <ActionForm action={saveCategoryAction} submitLabel={category ? "Save category" : "Add category"}>
      <input type="hidden" name="slug" value={category?.slug ?? ""} />
      <div className="grid gap-5 sm:grid-cols-2">
        <FormInput label="Name" name="name" required maxLength={40} defaultValue={category?.name} />
        <FormInput
          label="Name in Sinhala"
          name="sinhala"
          lang="si"
          maxLength={40}
          defaultValue={category?.sinhala}
          helper="Optional. Customers can search for it."
        />
      </div>
      <FormSelect
        label="Group"
        name="group"
        required
        options={[
          { value: "TRADITIONAL", label: "Traditional crafts" },
          { value: "MODERN", label: "Modern design" },
        ]}
        defaultValue={category?.group ?? "MODERN"}
      />
      <FormTextArea
        label="Short description"
        name="blurb"
        required
        maxLength={140}
        defaultValue={category?.blurb}
        helper="One sentence, shown at the top of the category’s page."
      />
      <FormInput
        label="Subcategories (comma separated)"
        name="subcategories"
        defaultValue={category?.subcategories.join(", ")}
        helper="Links to a search on the category’s page, for example: Masks, Sculptures."
      />
      <PhotoField initial={category?.photo.id ?? ""} />
      <FormInput
        label="Photo description"
        name="photo.alt"
        required
        maxLength={160}
        defaultValue={category?.photo.alt}
        helper="A few words for people using screen readers."
      />
    </ActionForm>
  );
}

function PhotoField({ initial }: { initial: string }) {
  const [id, setId] = useState(initial);
  const error = useFieldError("photo.id");
  return (
    <div>
      <p className="mb-1.5 text-[0.95rem] font-medium">
        Photo <span className="text-lacquer">*</span>
      </p>
      <PhotoUpload
        purpose="CATEGORY_PHOTO"
        label="Category photo"
        name="photo.id"
        value={id}
        onChange={setId}
        invalid={Boolean(error)}
      />
      {error ? (
        <p role="alert" className="mt-1 text-sm text-lacquer">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function DeleteCategoryButton({
  category,
  items,
  others,
}: {
  category: Pick<Category, "slug" | "name">;
  items: number;
  others: Pick<Category, "slug" | "name">[];
}) {
  return (
    <ConfirmAction
      action={deleteCategoryAction}
      label="Delete"
      title={`Delete “${category.name}”?`}
      description={
        items
          ? `Its ${items} ${items === 1 ? "item moves" : "items move"} to the category you choose. Links to the old category page stop working. This can’t be undone.`
          : "It has no items. Links to its page stop working. This can’t be undone."
      }
      fields={{ slug: category.slug }}
      extra={
        items ? (
          <FormSelect
            label="Move its items to"
            name="moveTo"
            required
            placeholder="Choose a category"
            options={others.map((c) => ({ value: c.slug, label: c.name }))}
            defaultValue=""
          />
        ) : undefined
      }
      confirmLabel="Delete category"
      tone="danger"
    />
  );
}
