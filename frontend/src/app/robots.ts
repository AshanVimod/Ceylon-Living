import type { MetadataRoute } from "next";

/** Signed-in pages aren't for search engines. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/account", "/seller", "/admin", "/sell/apply", "/checkout", "/api/"],
    },
  };
}
