import { describe, expect, it } from "vitest"
import {
  checkDocsPage,
  type DocsPageGroup,
  docsPageGroups,
  htmlIds,
} from "./docs-links.ts"
import { DOCS_LINKS } from "../src/lib/docs-catalog.ts"

const ORIGIN = "https://docs.example"

function group(page: DocsPageGroup["page"]): DocsPageGroup {
  const found = docsPageGroups(ORIGIN).find((entry) => entry.page === page)
  if (!found) {
    throw new Error(`no group for ${page}`)
  }
  return found
}

describe("docsPageGroups", () => {
  it("covers every link exactly once", () => {
    const links = docsPageGroups(ORIGIN).flatMap((entry) =>
      entry.links.map((link) => link.link)
    )
    expect(links.sort()).toEqual(Object.keys(DOCS_LINKS).sort())
  })

  it("groups a page with its headings on the given origin", () => {
    const security = group("security")
    expect(security.url).toBe(
      `${ORIGIN}/user-manual/security/authentication/`,
    )
    expect(security.links).toEqual([
      {
        link: "security",
        id: 6,
        hash: undefined,
        url: `${ORIGIN}/user-manual/security/authentication/`,
      },
      {
        link: "apiToken",
        id: 19,
        hash: "static-api-token",
        url: `${ORIGIN}/user-manual/security/authentication/#static-api-token`,
      },
    ])
  })
})

describe("htmlIds", () => {
  it("collects double- and single-quoted id attributes", () => {
    const ids = htmlIds(
      `<h2 id="static-api-token">Static</h2><div class="x" id='m'></div>` +
        `<span data-id="nope"></span>`,
    )
    expect([...ids].sort()).toEqual(["m", "static-api-token"])
  })
})

describe("checkDocsPage", () => {
  const security = group("security")

  it("passes when the page loads and every heading exists", () => {
    expect(
      checkDocsPage(security, {
        status: 200,
        html: `<h2 id="static-api-token">Static API Token</h2>`,
        finalUrl: security.url,
      }),
    ).toEqual([])
  })

  it("reports a heading that is gone", () => {
    const problems = checkDocsPage(security, {
      status: 200,
      html: `<h2 id="static-api-token-010">Static API Token</h2>`,
      finalUrl: security.url,
    })
    expect(problems).toEqual([
      expect.objectContaining({
        link: "apiToken",
        problem: "heading #static-api-token not found",
      }),
    ])
  })

  it("reports every link on a missing page", () => {
    const problems = checkDocsPage(security, {
      status: 404,
      html: "",
      finalUrl: security.url,
    })
    expect(problems.map((problem) => problem.link)).toEqual([
      "security",
      "apiToken",
    ])
    expect(problems[0].problem).toBe("page returned HTTP 404")
  })

  it("reports a page that redirects elsewhere", () => {
    const problems = checkDocsPage(security, {
      status: 200,
      html: `<h2 id="static-api-token"></h2>`,
      finalUrl: `${ORIGIN}/security/`,
    })
    expect(problems).toHaveLength(2)
    expect(problems[0].problem).toContain("redirects to")
  })

  it("reports a meta refresh redirect stub", () => {
    const problems = checkDocsPage(security, {
      status: 200,
      html:
        `<meta http-equiv="refresh" content="0; url=../new/"><h2 id="static-api-token"></h2>`,
      finalUrl: security.url,
    })
    expect(problems).toHaveLength(2)
    expect(problems[0].problem).toContain("redirect stub")
  })
})
