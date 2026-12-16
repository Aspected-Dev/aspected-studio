/**
 * Prints the permanent docs link table and, with `--live`, checks that every
 * link still lands on an existing page and heading.
 *
 * The JSON on stdout maps each permanent ID to its current docs URL. It is the
 * mapping the rdr.aspected.com forwarding service needs. Progress and problems
 * go to stderr, so stdout can be redirected to a file.
 *
 * ```bash
 * deno task check:docs-links                      # print the ID table
 * deno task check:docs-links -- --live            # also check docs.aspected.com
 * deno task check:docs-links -- --live --origin http://localhost:8000
 * ```
 */

import { DOCS_SITE_ORIGIN, docsRedirectTable } from "../src/lib/docs-catalog.ts"
import {
  checkDocsPage,
  type DocsLinkProblem,
  docsPageGroups,
  type FetchedPage,
} from "./docs-links.ts"

const FETCH_TIMEOUT_MS = 15_000

function argValue(name: string): string | undefined {
  const index = Deno.args.indexOf(name)
  return index >= 0 ? Deno.args[index + 1] : undefined
}

async function fetchPage(url: string): Promise<FetchedPage> {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })
    return {
      status: response.status,
      html: await response.text(),
      finalUrl: response.url || url,
    }
  } catch (caught) {
    const detail = caught instanceof Error ? caught.message : String(caught)
    console.error(`  ${url}: ${detail}`)
    return { status: 0, html: "", finalUrl: url }
  }
}

const origin = (argValue("--origin") ?? DOCS_SITE_ORIGIN).replace(/\/+$/, "")
const live = Deno.args.includes("--live")

console.log(JSON.stringify(docsRedirectTable(origin), null, 2))

if (!live) {
  Deno.exit(0)
}

const groups = docsPageGroups(origin)
const linkCount = groups.reduce((sum, group) => sum + group.links.length, 0)
console.error(
  `Checking ${linkCount} links on ${groups.length} pages at ${origin} ...`,
)

const problems: DocsLinkProblem[] = (
  await Promise.all(
    groups.map(async (group) =>
      checkDocsPage(group, await fetchPage(group.url))
    ),
  )
).flat().sort((a, b) => a.id - b.id)

if (problems.length > 0) {
  console.error(`\n${problems.length} broken docs link(s):`)
  for (const problem of problems) {
    console.error(
      `  #${problem.id} ${problem.link} → ${problem.url}\n    ${problem.problem}`,
    )
  }
  Deno.exit(1)
}

console.error("All docs links resolve.")
