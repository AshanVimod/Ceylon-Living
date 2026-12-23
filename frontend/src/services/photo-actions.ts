"use server";

import { savePhoto } from "@ceyliving/backend/marketplace";
import type { ActionResult } from "@/lib/action-result";
import type { Role, UploadPurpose } from "@/lib/types";
import { requireActor, runAction, UserError } from "./action-helpers";

const PURPOSES: UploadPurpose[] = ["PRODUCT_IMAGE", "SHOP_LOGO", "SHOP_BANNER", "APPLICATION_PHOTO", "CATEGORY_PHOTO"];

const mayAdd = (role: Role, purpose: UploadPurpose) => {
  if (purpose === "APPLICATION_PHOTO") return role === "CUSTOMER";
  if (purpose === "CATEGORY_PHOTO") return role === "ADMIN";
  // An admin may correct the photos of an item.
  return role === "SELLER" || (role === "ADMIN" && purpose === "PRODUCT_IMAGE");
};

/** Saves one photo. The browser has already made it a small JPEG; the backend checks it and makes a clean copy. */
export async function uploadPhotoAction(form: FormData): Promise<ActionResult & { photoId?: string }> {
  return runAction<ActionResult & { photoId?: string }>(async () => {
    const actor = await requireActor();
    const purpose = PURPOSES.find((p) => p === form.get("purpose"));
    const file = form.get("photo");
    if (!purpose || !(file instanceof File)) throw new UserError("Choose a photo.");
    if (!mayAdd(actor.role, purpose)) throw new UserError("Your account can’t add this photo.");
    return { ok: true, photoId: await savePhoto(actor.id, purpose, new Uint8Array(await file.arrayBuffer())) };
  });
}
