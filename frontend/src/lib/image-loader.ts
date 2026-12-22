type LoaderArgs = { src: string; width: number; quality?: number };

/** Sample photos are resized by the Unsplash photo service. The site's own photos are sent as they are. */
export default function imageLoader({ src, width, quality }: LoaderArgs): string {
  if (src.startsWith("/")) return src;
  const url = new URL(src);
  url.searchParams.set("auto", "format");
  url.searchParams.set("fit", "max");
  url.searchParams.set("w", String(width));
  url.searchParams.set("q", String(quality ?? 72));
  return url.href;
}
