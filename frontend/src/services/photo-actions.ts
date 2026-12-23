"use server";

import { savePhoto } from "@ceyliving/backend/marketplace";
import type { ActionResult } from "@/lib/action-result";
import type { UploadPurpose } from "@/lib/types";
import { requireActor, runAction, UserError } from "./action-helpers";

const PURPOSES: UploadPurpose[] = ["PRODUCT_IMAGE", "SHOP_LOGO", "SHOP_BANNER", "APPLICATION_PHOTO"];

/** Saves one photo. The browser has already made it a small JPEG; the backend checks it and makes a clean copy. */
export async function uploadPhotoAction(form: FormData): Promise<ActionResult & { photoId?: string }> {
  return runAction<ActionResult & { photoId?: string }>(async () => {
    const actor = await requireActor();
    const purpose = PURPOSES.find((p) => p === form.get("purpose"));
    const file = form.get("photo");
    if (!purpose || !(file instanceof File)) throw new UserError("Choose a photo.");
    if (actor.role !== (purpose === "APPLICATION_PHOTO" ? "CUSTOMER" : "SELLER"))
      throw new UserError("Your account can’t add this photo.");
    return { ok: true, photoId: await savePhoto(actor.id, purpose, new Uint8Array(await file.arrayBuffer())) };
  });
}
