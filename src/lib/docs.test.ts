import { afterEach, describe, expect, it, vi } from "vitest"
import {
  ASPECT_TYPE_DOCS,
  DOCS_LINK_MODE,
  DOCS_LINKS,
  DOCS_MENU,
  DOCS_PAGES,
  docsLinkForAspectType,
  docsLinkPage,
  docsUrl,
  HNSW_FIELD_DOCS,
  INDEX_FIELD_DOCS,
  openDocs,
} from "./docs.ts"
import { resolveDocsUrl } from "./docs-catalog.ts"

describe("docsUrl", () => {
  it("resolves links in this build's mode", () => {
    expect(docsUrl("gettingStarted")).toBe(
      resolveDocsUrl("gettingStarted", DOCS_LINK_MODE),
    )
    expect(docsUrl("apiToken")).toBe(
      resolveDocsUrl("apiToken", DOCS_LINK_MODE),
    )
  })

  it("defaults to the live docs site without redirect or local flags", () => {
    // vite.config.ts defines both flags as "false" unless set in the env.
    if (DOCS_LINK_MODE !== "direct") {
      return
    }
    expect(docsUrl("security")).toBe(
      "https://docs.aspected.com/user-manual/security/authentication/",
    )
    expect(docsUrl("accessControl")).toBe(
      "https://docs.aspected.com/user-manual/document-access-control/",
    )
  })
})

describe("openDocs", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("opens the docs URL in a new window", () => {
    const open = vi.fn().mockReturnValue(null)
    vi.stubGlobal("open", open)
    openDocs("apiToken")
    expect(open).toHaveBeenCalledWith(
      docsUrl("apiToken"),
      "_blank",
      "noopener,noreferrer",
    )
  })
})

describe("docsLinkPage", () => {
  it("returns the page an anchored link points at", () => {
    expect(docsLinkPage("apiToken")).toBe(DOCS_PAGES.security)
    expect(docsLinkPage("hnswEfSearch")).toBe(DOCS_PAGES.hnsw)
    expect(docsLinkPage("home")).toBe(DOCS_PAGES.home)
  })
})

describe("docsLinkForAspectType", () => {
  it("maps each resolver type", () => {
    expect(docsLinkForAspectType("enum")).toBe("resolverEnum")
    expect(docsLinkForAspectType("dict")).toBe("resolverDict")
  })
})

describe("derived link maps", () => {
  it("only reference links in the catalog", () => {
    const links = [
      ...DOCS_MENU.map((item) => item.link),
      ...Object.values(ASPECT_TYPE_DOCS),
      ...Object.values(INDEX_FIELD_DOCS).map((entry) => entry.link),
      ...Object.values(HNSW_FIELD_DOCS).map((entry) => entry.link),
    ]
    for (const link of links) {
      expect(DOCS_LINKS).toHaveProperty(link)
    }
  })

  it("points each HNSW field at its own heading", () => {
    for (const entry of Object.values(HNSW_FIELD_DOCS)) {
      expect(DOCS_LINKS[entry.link].page).toBe("hnsw")
    }
    const links = Object.values(HNSW_FIELD_DOCS).map((entry) => entry.link)
    expect(new Set(links).size).toBe(links.length)
  })
})
