import type { Metadata } from "next";

/**
 * Per-page metadata. A page-level `openGraph` replaces the layout's wholesale,
 * so every page that sets a title has to restate it for link previews, and the
 * canonical path is what keeps `?page=2` and tracking parameters from becoming
 * separate pages in a search index.
 */
export function pageMetadata({
  path,
  title,
  description,
}: {
  path: string;
  title: string;
  description?: string;
}): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { type: "website", siteName: "Verso", title, description, url: path },
  };
}
