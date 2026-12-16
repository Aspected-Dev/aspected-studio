import { describe, expect, it } from "vitest"
import {
  DOCS_LINKS,
  DOCS_LOCAL_ORIGIN,
  DOCS_PAGES,
  DOCS_REDIRECT_ORIGIN,
  DOCS_SITE_ORIGIN,
  type DocsLink,
  docsLinkDef,
  type DocsPage,
  docsRedirectTable,
  docsTargetUrl,
  resolveDocsUrl,
} from "./docs-catalog.ts"

const LINKS = Object.keys(DOCS_LINKS) as DocsLink[]

describe("DOCS_LINKS", () => {
  // Shipped Studio builds open these IDs through the forwarding service.
  // Changing, reusing, or dropping one breaks those builds. If this test
  // fails, add a new link with the next unused ID instead.
  it("keeps every permanent ID", () => {
    const ids = Object.fromEntries(
      LINKS.map((link) => [link, DOCS_LINKS[link].id]),
    )
    expect(ids).toEqual({
      home: 1,
      gettingStarted: 2,
      tutorial: 3,
      configuration: 4,
      hnsw: 5,
      security: 6,
      accessControl: 7,
      resolvers: 8,
      resolverEnum: 9,
      resolverText: 10,
      resolverNumber: 11,
      resolverDatetime: 12,
      resolverRaw: 13,
      resolverDict: 14,
      jsonPath: 15,
      combiningResolvers: 16,
      inspectingResolvers: 17,
      downloadingModels: 18,
      apiToken: 19,
      tutorialCreate: 20,
      tutorialTrain: 21,
      tutorialSearch: 22,
      tutorialSummary: 23,
      accessAssigning: 24,
      accessFiltering: 25,
      accessNull: 26,
      textModels: 27,
      hnswM: 28,
      hnswMmax: 29,
      hnswMmax0: 30,
      hnswML: 31,
      hnswEfConstruction: 32,
      hnswEfSearch: 33,
      hnswExtendCandidates: 34,
      hnswKeepPrunedConnections: 35,
      hnswMaxStoreSize: 36,
    })
  })

  it("uses unique positive integer IDs", () => {
    const ids = LINKS.map((link) => DOCS_LINKS[link].id)
    for (const id of ids) {
      expect(Number.isInteger(id) && id > 0).toBe(true)
    }
    expect(new Set(ids).size).toBe(ids.length)
  })

  it("has a page-level link for every catalog page", () => {
    for (const page of Object.keys(DOCS_PAGES) as DocsPage[]) {
      expect(DOCS_LINKS[page]).toMatchObject({ page })
      expect(DOCS_LINKS[page]).not.toHaveProperty("hash")
    }
  })

  it("stores heading slugs without a leading hash sign", () => {
    for (const link of LINKS) {
      const { hash } = docsLinkDef(link)
      if (hash !== undefined) {
        expect(hash).toMatch(/^[a-z0-9][a-z0-9_-]*$/)
      }
    }
  })
})

describe("docsTargetUrl", () => {
  it("joins origin, page path, and heading", () => {
    expect(docsTargetUrl("home", DOCS_SITE_ORIGIN)).toBe(
      "https://docs.aspected.com/",
    )
    expect(docsTargetUrl("resolverEnum", DOCS_SITE_ORIGIN)).toBe(
      "https://docs.aspected.com/resolvers/enum/",
    )
    expect(docsTargetUrl("jsonPath", DOCS_SITE_ORIGIN)).toBe(
      "https://docs.aspected.com/resolvers/#jsonpath-expressions",
    )
    expect(docsTargetUrl("hnswM", "http://localhost:8000/")).toBe(
      "http://localhost:8000/user-manual/hnsw-parameters/#m",
    )
  })

  it("points the API token link at the current heading", () => {
    // The heading lost its version suffix (`static-api-token-010`) when
    // the docs moved version info into a badge.
    expect(docsTargetUrl("apiToken", DOCS_SITE_ORIGIN)).toBe(
      "https://docs.aspected.com/user-manual/security/authentication/#static-api-token",
    )
  })
})

describe("resolveDocsUrl", () => {
  it("opens the live docs site in direct mode", () => {
    expect(resolveDocsUrl("tutorialTrain", "direct")).toBe(
      `${DOCS_SITE_ORIGIN}/tutorial/#step-3-train-the-index`,
    )
  })

  it("opens the local mkdocs server in local mode", () => {
    expect(resolveDocsUrl("tutorialTrain", "local")).toBe(
      `${DOCS_LOCAL_ORIGIN}/tutorial/#step-3-train-the-index`,
    )
  })

  it("opens the permanent ID without a heading in redirect mode", () => {
    expect(resolveDocsUrl("home", "redirect")).toBe(
      `${DOCS_REDIRECT_ORIGIN}/1`,
    )
    expect(resolveDocsUrl("tutorialTrain", "redirect")).toBe(
      `${DOCS_REDIRECT_ORIGIN}/21`,
    )
  })
})

describe("docsRedirectTable", () => {
  it("lists every link once, sorted by ID", () => {
    const table = docsRedirectTable()
    expect(table).toHaveLength(LINKS.length)
    expect(table.map((row) => row.id)).toEqual(
      [...table.map((row) => row.id)].sort((a, b) => a - b),
    )
    expect(table[0]).toEqual({
      id: 1,
      link: "home",
      url: "https://docs.aspected.com/",
    })
  })

  it("maps each ID to the current docs URL on the given origin", () => {
    const row = docsRedirectTable(DOCS_LOCAL_ORIGIN).find((entry) =>
      entry.link === "apiToken"
    )
    expect(row).toEqual({
      id: 19,
      link: "apiToken",
      url:
        `${DOCS_LOCAL_ORIGIN}/user-manual/security/authentication/#static-api-token`,
    })
  })
})
