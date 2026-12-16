import type { AspectType } from "@/lib/aspected/types.ts"
import {
  DOCS_LINKS,
  DOCS_PAGES,
  type DocsLink,
  type DocsLinkMode,
  type DocsPage,
  resolveDocsUrl,
} from "@/lib/docs-catalog.ts"

export { DOCS_LINKS, DOCS_PAGES }
export type { DocsLink, DocsLinkMode, DocsPage }

/**
 * How this build links to the Aspected docs, fixed at build time:
 * - `VITE_DOCS_LOCAL=true` (e.g. `deno task dev:all`) points at the local
 *   mkdocs dev server on port 8000. It wins over redirects.
 * - `VITE_DOCS_REDIRECTS=true` opens permanent IDs on the forwarding service.
 * - Otherwise Studio opens docs.aspected.com by current path and heading.
 */
export const DOCS_LINK_MODE: DocsLinkMode =
  import.meta.env.VITE_DOCS_LOCAL === "true"
    ? "local"
    : import.meta.env.VITE_DOCS_REDIRECTS === "true"
    ? "redirect"
    : "direct"

/** Help menu entries shown in the sidebar Get help menu. */
export const DOCS_MENU: Array<{ link: DocsLink }> = [
  { link: "gettingStarted" },
  { link: "tutorial" },
  { link: "resolvers" },
  { link: "hnsw" },
  { link: "accessControl" },
  { link: "security" },
  { link: "configuration" },
]

/** Per-aspect-type docs link. */
export const ASPECT_TYPE_DOCS: Record<AspectType, DocsLink> = {
  enum: "resolverEnum",
  text: "resolverText",
  number: "resolverNumber",
  datetime: "resolverDatetime",
  raw: "resolverRaw",
  dict: "resolverDict",
}

/** Index-level field helpers for schema badges and the create-index form. */
export const INDEX_FIELD_DOCS: Record<
  "numDims" | "idSize" | "distanceType",
  { link: DocsLink; label: string; blurb: string }
> = {
  numDims: {
    link: "resolvers",
    label: "Index dimensions",
    blurb: "Total dimensions are the sum of each resolver's embedding size.",
  },
  idSize: {
    link: "tutorialCreate",
    label: "ID size",
    blurb: "Maximum stored document id length.",
  },
  distanceType: {
    link: "resolvers",
    label: "Distance",
    blurb: "How neighbours are ranked when searching this index.",
  },
}

/** HNSW field helpers keyed by the create-index form field name. */
export const HNSW_FIELD_DOCS: Record<
  string,
  { link: DocsLink; blurb: string }
> = {
  M: {
    link: "hnswM",
    blurb:
      "Neighbours each new vector tries to connect to. Typical range is 5 to 48. Default 16.",
  },
  Mmax: {
    link: "hnswMmax",
    blurb: "Max connections on upper layers. Usually equal to M.",
  },
  Mmax0: {
    link: "hnswMmax0",
    blurb: "Max connections on layer 0. Usually 2M. Important for high recall.",
  },
  mL: {
    link: "hnswML",
    blurb:
      "Layer promotion factor. Usually 1 / ln(M). Leave empty unless you know why.",
  },
  efConstruction: {
    link: "hnswEfConstruction",
    blurb:
      "Candidate list size while building. Higher improves graph quality and slows inserts.",
  },
  efSearch: {
    link: "hnswEfSearch",
    blurb:
      "Candidate list size at query time. Higher improves recall and latency. Must be at least k.",
  },
  extendCandidates: {
    link: "hnswExtendCandidates",
    blurb:
      "Expand candidates with their neighbours. Helps clustered data. Default true.",
  },
  keepPrunedConnections: {
    link: "hnswKeepPrunedConnections",
    blurb:
      "Fill leftover slots with pruned neighbours so degree stays near M. Default true.",
  },
  maxStoreSize: {
    link: "hnswMaxStoreSize",
    blurb:
      "Max vectors per on-disk file. Does not change search results. Default 10000.",
  },
}

/**
 * Docs URL for a link in this build's {@link DOCS_LINK_MODE}.
 */
export function docsUrl(link: DocsLink): string {
  return resolveDocsUrl(link, DOCS_LINK_MODE)
}

/**
 * Opens a docs link in a new window. Does not navigate Studio.
 */
export function openDocs(link: DocsLink): Window | null {
  return window.open(docsUrl(link), "_blank", "noopener,noreferrer")
}

/**
 * Page a link points at, for its title and tooltip blurb.
 */
export function docsLinkPage(
  link: DocsLink,
): (typeof DOCS_PAGES)[DocsPage] {
  return DOCS_PAGES[DOCS_LINKS[link].page]
}

/**
 * Docs link for an aspect resolver type.
 */
export function docsLinkForAspectType(type: AspectType): DocsLink {
  return ASPECT_TYPE_DOCS[type]
}
