import "server-only";
import { isUploadId } from "@/lib/photos";
import type { UploadPurpose } from "@/lib/types";
import { mockPhotos } from "@/mocks/db";
import { UserError } from "./action-helpers";
import type { SessionUser } from "./session";

/** Photos already on the item may stay. New ones must be this person's own uploads, made for this place. */
export function assertPhotosUsable(
  ownerId: string,
  purpose: UploadPurpose,
  ids: string[],
  alreadyThere: string[] = [],
): void {
  for (const id of ids) {
    if (alreadyThere.includes(id)) continue;
    const photo = isUploadId(id) ? mockPhotos().get(id) : undefined;
    if (photo?.ownerId !== ownerId || photo.purpose !== purpose)
      throw new UserError("A photo is missing. Add it again and save.");
  }
}

/** The answer to a photo's address. Application photos only open for the applicant and admins. */
export function photoResponse(id: string, viewer?: SessionUser | null): Response {
  const photo = mockPhotos().get(id);
  const isPrivate = photo?.purpose === "APPLICATION_PHOTO";
  const isAdmin = viewer?.role === "ADMIN" && !viewer.needsTwoStep;
  if (!photo || (isPrivate && viewer?.id !== photo.ownerId && !isAdmin))
    return new Response("Not found", { status: 404 });
  return new Response(photo.bytes, {
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": isPrivate ? "private, no-store" : "public, max-age=3600",
    },
  });
}
