/**
 * Playwright reporter that scans every e2e artifact for secrets once the run
 * is over.
 *
 * It must be the last reporter in `playwright.config.ts`, so the HTML report
 * has been written by the time it runs. On a finding it prints where (never
 * what), deletes all artifacts so nothing can be uploaded, and fails the run.
 *
 * @module
 */

import { rm } from "node:fs/promises"
import path from "node:path"
import process from "node:process"
import type {
  FullConfig,
  FullResult,
  Reporter,
} from "@playwright/test/reporter"
import { E2E_ARTIFACT_DIRS } from "./artifacts.ts"
import { collectEnvSecrets, formatFindings, scanPaths } from "./leak-scan.ts"

/** Scans e2e artifacts for secrets at the end of a run. */
export default class LeakReporter implements Reporter {
  private rootDir = process.cwd()

  onBegin(config: FullConfig): void {
    // Not config.rootDir: Playwright sets that to testDir (e2e/specs), while
    // the artifact folders sit next to playwright.config.ts.
    if (config.configFile) this.rootDir = path.dirname(config.configFile)
  }

  async onEnd(_result: FullResult): Promise<{ status?: FullResult["status"] }> {
    const dirs = E2E_ARTIFACT_DIRS.map((dir) => path.resolve(this.rootDir, dir))
    const findings = await scanPaths(dirs, {
      secrets: collectEnvSecrets(process.env),
    })
    if (findings.length === 0) return {}

    await Promise.all(
      dirs.map((dir) => rm(dir, { recursive: true, force: true })),
    )
    console.error(
      `\nLeak scan: found ${findings.length} possible secret(s) in e2e ` +
        `artifacts. All artifacts were deleted so none can be uploaded.\n` +
        formatFindings(findings) + "\n",
    )
    return { status: "failed" }
  }

  printsToStdio(): boolean {
    return false
  }
}
