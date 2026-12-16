/**
 * Catalog of the Aspected product docs pages Studio links to, and the
 * permanent link IDs Studio uses for them.
 *
 * This module is plain data plus pure URL builders. It reads no build-time
 * environment, so Deno utility scripts (`deno task check:docs-links`) can
 * import it as well as the Vite app. The app-facing helpers that pick a mode
 * from the build live in `docs.ts`.
 */

/** Origin of the live Aspected docs site. */
export const DOCS_SITE_ORIGIN = "https://docs.aspected.com"

/** Origin of the local mkdocs dev server (`deno task dev:docs`). */
export const DOCS_LOCAL_ORIGIN = "http://localhost:8000"

/**
 * Origin of the permanent-link forwarding service. `/{id}` on this origin
 * redirects to the current docs page and heading for that ID, so links in
 * shipped Studio builds survive docs reorganizations.
 *
 * The service is tracked in an Aspected story and the origin is not final:
 * confirm it with the service owner before turning on redirect mode.
 */
export const DOCS_REDIRECT_ORIGIN = "https://rdr.aspected.com"

/** Docs pages Studio opens: current path, title, and tooltip blurb. */
export const DOCS_PAGES = {
  home: {
    path: "/",
    title: "Documentation",
    blurb: "Aspected is a vector index that supports sparse queries.",
  },
  gettingStarted: {
    path: "/getting-started/",
    title: "Getting started",
    blurb: "Run Aspected with Docker and expose port 8080.",
  },
  tutorial: {
    path: "/tutorial/",
    title: "Tutorial",
    blurb: "Create an index, train it with documents, and search.",
  },
  configuration: {
    path: "/user-manual/configuration/",
    title: "Configuration",
    blurb: "Server, logging, storage, and GGUF model paths.",
  },
  hnsw: {
    path: "/user-manual/hnsw-parameters/",
    title: "HNSW parameters",
    blurb: "Graph knobs that trade recall, memory, and speed.",
  },
  security: {
    path: "/user-manual/security/authentication/",
    title: "Authentication",
    blurb:
      "Static API token and granular JWT access on the Authorization header.",
  },
  accessControl: {
    path: "/user-manual/document-access-control/",
    title: "Document access control",
    blurb: "Tag documents with access keys and filter search results.",
  },

  resolvers: {
    path: "/resolvers/",
    title: "Resolvers",
    blurb: "Each aspect converts a document field into a vector.",
  },
  resolverEnum: {
    path: "/resolvers/enum/",
    title: "Enum resolver",
    blurb: "Maps a closed set of strings onto a radial embedding.",
  },
  resolverText: {
    path: "/resolvers/text/",
    title: "Text resolver",
    blurb: "Embeds free text with a GGUF model from the models directory.",
  },
  resolverNumber: {
    path: "/resolvers/number/",
    title: "Number resolver",
    blurb: "Maps a number in a min/max range onto two dimensions.",
  },
  resolverDatetime: {
    path: "/resolvers/datetime/",
    title: "DateTime resolver",
    blurb:
      "Embeds timestamps at hour, day, weekday, month, year, or timestamp granularity.",
  },
  resolverRaw: {
    path: "/resolvers/raw/",
    title: "Raw resolver",
    blurb: "Stores a pre-computed float vector of a fixed length.",
  },
  resolverDict: {
    path: "/resolvers/dictionary/",
    title: "Dictionary resolver",
    blurb: "Maps licensed string keys to numbers, then a radial embedding.",
  },
} as const

/** Key of a page in {@link DOCS_PAGES}. */
export type DocsPage = keyof typeof DOCS_PAGES

/** One permanent docs link: its ID and where it currently points. */
export type DocsLinkDef = {
  /** Permanent redirect ID. See {@link DOCS_LINKS} for the rules. */
  readonly id: number
  /** Page the link currently points at. */
  readonly page: DocsPage
  /** Heading slug on that page (Material mkdocs `id`), without `#`. */
  readonly hash?: string
}

/**
 * Every docs target Studio links to, one entry per page or page heading.
 *
 * `id` is the link's permanent redirect ID. In redirect mode Studio opens
 * `{DOCS_REDIRECT_ORIGIN}/{id}` and the forwarding service sends the reader to
 * the current location. That way a docs move only needs a mapping update, not
 * a new Studio release.
 *
 * Rules for IDs:
 * - Append only. Give a new target the next unused number.
 * - Never change or reuse an ID, even when a link is removed. Shipped builds
 *   keep opening the old ID.
 * - When the docs move, update `page`/`hash` here (used by direct and local
 *   mode) and the forwarding service mapping. Leave the ID alone.
 *
 * Page-level links share their key with {@link DOCS_PAGES}.
 */
export const DOCS_LINKS = {
  home: { id: 1, page: "home" },
  gettingStarted: { id: 2, page: "gettingStarted" },
  tutorial: { id: 3, page: "tutorial" },
  configuration: { id: 4, page: "configuration" },
  hnsw: { id: 5, page: "hnsw" },
  security: { id: 6, page: "security" },
  accessControl: { id: 7, page: "accessControl" },
  resolvers: { id: 8, page: "resolvers" },
  resolverEnum: { id: 9, page: "resolverEnum" },
  resolverText: { id: 10, page: "resolverText" },
  resolverNumber: { id: 11, page: "resolverNumber" },
  resolverDatetime: { id: 12, page: "resolverDatetime" },
  resolverRaw: { id: 13, page: "resolverRaw" },
  resolverDict: { id: 14, page: "resolverDict" },

  jsonPath: { id: 15, page: "resolvers", hash: "jsonpath-expressions" },
  combiningResolvers: {
    id: 16,
    page: "resolvers",
    hash: "combining-resolvers",
  },
  inspectingResolvers: {
    id: 17,
    page: "resolvers",
    hash: "inspecting-resolvers",
  },
  downloadingModels: {
    id: 18,
    page: "resolverText",
    hash: "downloading-models",
  },
  apiToken: { id: 19, page: "security", hash: "static-api-token" },
  tutorialCreate: {
    id: 20,
    page: "tutorial",
    hash: "step-1-create-the-index",
  },
  tutorialTrain: { id: 21, page: "tutorial", hash: "step-3-train-the-index" },
  tutorialSearch: {
    id: 22,
    page: "tutorial",
    hash: "step-4-search-single-aspect",
  },
  tutorialSummary: { id: 23, page: "tutorial", hash: "summary" },
  accessAssigning: {
    id: 24,
    page: "accessControl",
    hash: "assigning-access-keys",
  },
  accessFiltering: {
    id: 25,
    page: "accessControl",
    hash: "filtering-search-results",
  },
  accessNull: {
    id: 26,
    page: "accessControl",
    hash: "including-documents-with-no-access-keys",
  },
  textModels: {
    id: 27,
    page: "gettingStarted",
    hash: "using-the-text-resolver-embedding-models",
  },

  hnswM: { id: 28, page: "hnsw", hash: "m" },
  hnswMmax: { id: 29, page: "hnsw", hash: "mmax" },
  hnswMmax0: { id: 30, page: "hnsw", hash: "mmax0" },
  hnswML: { id: 31, page: "hnsw", hash: "ml" },
  hnswEfConstruction: { id: 32, page: "hnsw", hash: "efconstruction" },
  hnswEfSearch: { id: 33, page: "hnsw", hash: "efsearch" },
  hnswExtendCandidates: { id: 34, page: "hnsw", hash: "extendcandidates" },
  hnswKeepPrunedConnections: {
    id: 35,
    page: "hnsw",
    hash: "keepprunedconnections",
  },
  hnswMaxStoreSize: { id: 36, page: "hnsw", hash: "maxstoresize" },
} as const satisfies Record<string, DocsLinkDef>

/** Key of a link in {@link DOCS_LINKS}. */
export type DocsLink = keyof typeof DOCS_LINKS

/**
 * How Studio builds docs URLs:
 * - `direct`: the live docs site, by current path and heading.
 * - `local`: the local mkdocs dev server, by current path and heading.
 * - `redirect`: the forwarding service, by permanent ID.
 */
export type DocsLinkMode = "direct" | "local" | "redirect"

/** Catalog entry for a link, typed so the optional `hash` is readable. */
export function docsLinkDef(link: DocsLink): DocsLinkDef {
  return DOCS_LINKS[link]
}

/**
 * Current docs URL for a link on the given origin: page path plus heading
 * hash. This is where the link's permanent ID should redirect to.
 */
export function docsTargetUrl(link: DocsLink, origin: string): string {
  const { page, hash } = docsLinkDef(link)
  const url = new URL(DOCS_PAGES[page].path, `${origin.replace(/\/+$/, "")}/`)
  if (hash) {
    url.hash = hash
  }
  return url.toString()
}

/**
 * URL Studio opens for a link in the given mode. Redirect URLs carry no hash:
 * the forwarding service's target includes the heading.
 */
export function resolveDocsUrl(link: DocsLink, mode: DocsLinkMode): string {
  if (mode === "redirect") {
    return `${DOCS_REDIRECT_ORIGIN}/${docsLinkDef(link).id}`
  }
  return docsTargetUrl(
    link,
    mode === "local" ? DOCS_LOCAL_ORIGIN : DOCS_SITE_ORIGIN,
  )
}

/** One row of the forwarding service mapping. */
export type DocsRedirectRow = {
  id: number
  link: DocsLink
  url: string
}

/**
 * Permanent ID to current docs URL for every link, sorted by ID. This is the
 * mapping the forwarding service needs. Defaults to the live docs site.
 */
export function docsRedirectTable(
  origin: string = DOCS_SITE_ORIGIN,
): DocsRedirectRow[] {
  return (Object.keys(DOCS_LINKS) as DocsLink[])
    .map((link) => ({
      id: docsLinkDef(link).id,
      link,
      url: docsTargetUrl(link, origin),
    }))
    .sort((a, b) => a.id - b.id)
}
