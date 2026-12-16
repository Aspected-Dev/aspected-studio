/**
 * Pure helpers for `deno task check:docs-links`: group Studio's docs links by
 * page and check a fetched page for each link's heading.
 */

import {
  DOCS_LINKS,
  DOCS_PAGES,
  type DocsLink,
  docsLinkDef,
  type DocsPage,
  docsTargetUrl,
} from "../src/lib/docs-catalog.ts"

/** One docs link as the checker sees it. */
export type CheckedLink = {
  link: DocsLink
  id: number
  hash?: string
  url: string
}

/** All links that point at one docs page, so each page is fetched once. */
export type DocsPageGroup = {
  page: DocsPage
  url: string
  links: CheckedLink[]
}

/** A link whose target is missing or moved. */
export type DocsLinkProblem = CheckedLink & { problem: string }

/** What the checker fetched for a page. */
export type FetchedPage = {
  status: number
  html: string
  /** Final URL after HTTP redirects. */
  finalUrl: string
}

/**
 * Groups every link in the catalog by the page it points at, on `origin`.
 * Pages no link points at are left out.
 */
export function docsPageGroups(origin: string): DocsPageGroup[] {
  const base = `${origin.replace(/\/+$/, "")}/`
  return (Object.keys(DOCS_PAGES) as DocsPage[])
    .map((page) => ({
      page,
      url: new URL(DOCS_PAGES[page].path, base).toString(),
      links: (Object.keys(DOCS_LINKS) as DocsLink[])
        .filter((link) => docsLinkDef(link).page === page)
        .map((link) => {
          const { id, hash } = docsLinkDef(link)
          return { link, id, hash, url: docsTargetUrl(link, origin) }
        }),
    }))
    .filter((group) => group.links.length > 0)
}

/** Every `id` attribute value in an HTML document. */
export function htmlIds(html: string): Set<string> {
  const ids = new Set<string>()
  for (const match of html.matchAll(/\sid\s*=\s*(["'])(.*?)\1/g)) {
    ids.add(match[2])
  }
  return ids
}

/**
 * Problems for one page's links: the page failed or moved, or a heading
 * the link targets is gone.
 */
export function checkDocsPage(
  group: DocsPageGroup,
  fetched: FetchedPage,
): DocsLinkProblem[] {
  const all = (problem: string) =>
    group.links.map((link) => ({ ...link, problem }))

  if (fetched.status !== 200) {
    return all(`page returned HTTP ${fetched.status}`)
  }
  if (stripHash(fetched.finalUrl) !== stripHash(group.url)) {
    return all(`page redirects to ${fetched.finalUrl}; update its path`)
  }
  if (/<meta[^>]+http-equiv\s*=\s*["']?refresh/i.test(fetched.html)) {
    return all("page is a redirect stub; update its path")
  }

  const ids = htmlIds(fetched.html)
  return group.links
    .filter((link) => link.hash !== undefined && !ids.has(link.hash))
    .map((link) => ({ ...link, problem: `heading #${link.hash} not found` }))
}

function stripHash(url: string): string {
  const parsed = new URL(url)
  parsed.hash = ""
  return parsed.toString()
}
