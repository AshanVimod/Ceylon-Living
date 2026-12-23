import { photoResponse } from "@/services/photos";

/** Photos people added. */
export async function GET(_: Request, { params }: { params: Promise<{ photoId: string }> }) {
  return photoResponse((await params).photoId);
}
