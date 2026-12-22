import { describe, expect, it } from "vitest";
import imageLoader from "./image-loader";
import { photoUrl } from "./photos";

describe("image loader", () => {
  it("sends uploaded photos as they are", () => {
    const id = "upl_3f1c2b9a-1d2e-4f50-8a6b-0c9d8e7f6a5b";
    expect(imageLoader({ src: photoUrl(id), width: 640 })).toBe(`/photos/${id}`);
  });

  it("asks the photo service for the right size of a sample photo", () => {
    expect(imageLoader({ src: photoUrl("1786468539104-e03f3ae580ea"), width: 400 })).toBe(
      "https://images.unsplash.com/photo-1786468539104-e03f3ae580ea?auto=format&fit=max&w=400&q=72",
    );
  });
});
