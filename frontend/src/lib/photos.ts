// Photo ids and their addresses. Safe for browser code.
// A photo id is either an upload ("upl_…") or an Unsplash id (the sample data). Data holds ids, never addresses.

export const UPLOAD_ID = /^upl_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const UNSPLASH_ID = /^[A-Za-z0-9-]{6,80}$/;

export const isUploadId = (id: string) => UPLOAD_ID.test(id);

export function photoUrl(id: string): string {
  return isUploadId(id) ? `/photos/${id}` : `https://images.unsplash.com/photo-${id}`;
}
