import "server-only";
import { findPhoto } from "@ceyliving/backend/marketplace";
import { currentUser } from "./session";

/** The answer to a photo's address. Application photos only open for the applicant and admins. */
export async function photoResponse(id: string): Promise<Response> {
  const photo = await findPhoto(id);
  const isPrivate = photo?.purpose === "APPLICATION_PHOTO";
  const viewer = isPrivate ? await currentUser() : null;
  const isAdmin = viewer?.role === "ADMIN" && !viewer.needsTwoStep;
  if (!photo || (isPrivate && viewer?.id !== photo.ownerId && !isAdmin))
    return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(photo.bytes, {
    headers: {
      "Content-Type": "image/jpeg",
      // A photo never changes: a new one gets a new address.
      "Cache-Control": isPrivate ? "private, no-store" : "public, max-age=31536000, immutable",
    },
  });
}
