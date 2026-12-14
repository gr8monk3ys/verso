import type { MetadataRoute } from "next";
import { baseUrl } from "@/lib/base-url";

export const dynamic = "force-dynamic";

/**
 * Work pages are the point of being crawlable: a peer review corpus for
 * artworks doesn't exist anywhere else, and search is how people find it.
 *
 * This was a static public/robots.txt with `Sitemap: /sitemap.xml` — but the
 * Sitemap directive requires an absolute URL, and a static file cannot know
 * the origin. Generated instead, from the same VERSO_BASE_URL everything else
 * derives absolute links from.
 */
export default function robots(): MetadataRoute.Robots {
  const base = baseUrl();
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/internal/", "/me/", "/api/", "/reset/", "/forgot", "/unsubscribe/", "/confirm-mail/"],
    },
    sitemap: `${base}/sitemap.xml`,
  };
}
