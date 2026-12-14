/**
 * CLI: scans e2e artifacts for secrets. CI runs it as a gate before uploading
 * anything.
 *
 * Usage: `deno task e2e:scan`
 *
 * Exits 1 and deletes every artifact directory when it finds something.
 * Output names what matched and where, never the matched value.
 *
 * @module
 */

import { rm } from "node:fs/promises"
import { E2E_ARTIFACT_DIRS } from "./support/artifacts.ts"
import {
  collectEnvSecrets,
  formatFindings,
  scanPaths,
} from "./support/leak-scan.ts"

const findings = await scanPaths(E2E_ARTIFACT_DIRS, {
  secrets: collectEnvSecrets(Deno.env.toObject()),
})

if (findings.length > 0) {
  await Promise.all(
    E2E_ARTIFACT_DIRS.map((dir) => rm(dir, { recursive: true, force: true })),
  )
  console.error(
    `Leak scan: found ${findings.length} possible secret(s). Deleted ` +
      `${E2E_ARTIFACT_DIRS.join(", ")}.\n${formatFindings(findings)}`,
  )
  Deno.exit(1)
}

console.log(`Leak scan: no secrets found in ${E2E_ARTIFACT_DIRS.join(", ")}.`)
