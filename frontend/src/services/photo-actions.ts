"use server";

import type { ActionResult } from "@/lib/action-result";
import type { UploadPurpose } from "@/lib/types";
import { mockPhotos } from "@/mocks/db";
import { requireActor, runAction, UserError } from "./action-helpers";

const PURPOSES: UploadPurpose[] = ["PRODUCT_IMAGE", "SHOP_LOGO", "SHOP_BANNER", "APPLICATION_PHOTO"];
const MAX_BYTES = 900_000;
const MAX_PHOTOS = 200;

/** Keeps one photo in memory until the site restarts. The browser has already made it a small JPEG. */
export async function uploadPhotoAction(form: FormData): Promise<ActionResult & { photoId?: string }> {
  return runAction<ActionResult & { photoId?: string }>(async () => {
    const actor = await requireActor();
    const purpose = PURPOSES.find((p) => p === form.get("purpose"));
    const file = form.get("photo");
    if (!purpose || !(file instanceof File)) throw new UserError("Choose a photo.");
    if (actor.role !== (purpose === "APPLICATION_PHOTO" ? "CUSTOMER" : "SELLER"))
      throw new UserError("Your account can’t add this photo.");
    if (file.size > MAX_BYTES) throw new UserError("That photo is too large. Try another one.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff))
      throw new UserError("That photo can’t be used. Try another one.");
    if (mockPhotos().size >= MAX_PHOTOS) throw new UserError("The demo is full of photos. Restart it to add more.");
    const photoId = `upl_${crypto.randomUUID()}`;
    mockPhotos().set(photoId, { ownerId: actor.id, purpose, bytes });
    return { ok: true, photoId };
  });
}
