import sharp from "sharp";
import { database, newId, type Tx } from "../database/client";
import type { PhotoPurpose } from "../database/generated/client";
import { UserError } from "../errors";
import { MS } from "../rules";
import { limitUse } from "../security/attempts";

// Photos people add. They are kept in the database, so a backup holds everything, and one place decides who may see
// them. To move them to a storage service later, only this file changes.

const UPLOAD_ID = /^upl_[0-9a-f-]{36}$/;
const LIMITS = { inputBytes: 8_000_000, pixels: 40_000_000, minSide: 200, side: 2000, quality: 84 };
/** Photos added but never saved on anything are removed after this time. */
const UNUSED_AFTER = 2 * MS.day;

/**
 * Saves a photo and returns its id. It is decoded and written again as a new JPEG: whatever else the file held, such
 * as the place where it was taken or hidden code, is gone.
 */
export async function savePhoto(ownerId: string, purpose: PhotoPurpose, file: Uint8Array): Promise<string> {
  await limitUse("photo", ownerId);
  if (file.byteLength > LIMITS.inputBytes) throw new UserError("That photo is too large. Try another one.");
  const bytes = await smallJpeg(file);
  const { id } = await database().photo.create({ data: { id: newId("upl"), ownerId, purpose, bytes } });
  return id;
}

async function smallJpeg(file: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  try {
    const image = sharp(file, { limitInputPixels: LIMITS.pixels, failOn: "error" });
    const { format, width, height } = await image.metadata();
    if (["jpeg", "png", "webp"].includes(format) && Math.min(width, height) >= LIMITS.minSide)
      return new Uint8Array(
        await image
          .autoOrient()
          .resize({ width: LIMITS.side, height: LIMITS.side, fit: "inside", withoutEnlargement: true })
          .flatten({ background: "#ffffff" })
          .jpeg({ quality: LIMITS.quality })
          .toBuffer(),
      );
  } catch {
    // Not a photo, or a damaged one: the message below.
  }
  throw new UserError(`That photo can’t be used. Try another one, at least ${LIMITS.minSide} pixels wide and high.`);
}

export async function findPhoto(id: string) {
  return UPLOAD_ID.test(id) ? await database().photo.findUnique({ where: { id } }) : null;
}

/** Photos already on the item may stay. New ones must be this person's own, added for this place. */
export async function assertPhotosUsable(
  tx: Tx,
  ownerId: string,
  purpose: PhotoPurpose,
  ids: string[],
  alreadyThere: string[] = [],
): Promise<void> {
  const added = [...new Set(ids)].filter((id) => !alreadyThere.includes(id));
  const found = await tx.photo.count({ where: { id: { in: added }, ownerId, purpose } });
  if (found !== added.length) throw new UserError("A photo is missing. Add it again and save.");
}

/** Removes photos that nothing shows: never saved, or taken off since. */
export async function removeUnusedPhotos(now = new Date()): Promise<number> {
  return database().$executeRaw`
    DELETE FROM photos p WHERE p.created_at < ${new Date(now.getTime() - UNUSED_AFTER)}
      AND NOT EXISTS (SELECT 1 FROM product_images i WHERE i.photo_id = p.id)
      AND NOT EXISTS (SELECT 1 FROM categories c WHERE c.photo_id = p.id)
      AND NOT EXISTS (SELECT 1 FROM shops s WHERE p.id IN (s.logo_photo_id, s.banner_photo_id, s.portrait_photo_id))
      AND NOT EXISTS (SELECT 1 FROM seller_applications a WHERE p.id = ANY (a.work_photo_ids))`;
}
