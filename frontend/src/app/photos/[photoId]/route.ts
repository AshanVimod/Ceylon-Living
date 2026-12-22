import { photoResponse } from "@/services/photos";
import { currentUser } from "@/services/session";

/** Photos people added to the demo. */
export async function GET(_: Request, { params }: { params: Promise<{ photoId: string }> }) {
  return photoResponse((await params).photoId, await currentUser());
}
