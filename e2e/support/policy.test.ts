import { readFileSync } from "node:fs"
import path from "node:path"
import process from "node:process"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import config from "../../playwright.config.ts"
import { DEFAULT_E2E_WORKERS, e2eWorkers, memoryCap } from "./resources.ts"
import {
  E2E_ARTIFACT_DIRS,
  HTML_REPORT_DIR,
  TEST_RESULTS_DIR,
} from "./artifacts.ts"

/**
 * Guard rails for the e2e setup itself. These fail when a change would let
 * e2e output capture more than it should, or would wire real secrets into the
 * mocked-only suite.
 */

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
)
const repoFile = (file: string) =>
  readFileSync(path.join(repoRoot, file), "utf8")

function reporterEntries(): {
  name: string
  options: Record<string, unknown>
}[] {
  const list: readonly (readonly unknown[])[] = Array.isArray(config.reporter)
    ? config.reporter
    : []
  return list.map((entry) => ({
    name: String(entry[0]),
    options: (entry[1] ?? {}) as Record<string, unknown>,
  }))
}

type UseOptions = {
  video?: unknown
  contextOptions?: { recordHar?: unknown }
}

describe("e2e policy", () => {
  it("keeps video off and never records HAR files", () => {
    const uses: (UseOptions | undefined)[] = [
      config.use,
      ...(config.projects ?? []).map((project) => project.use),
    ]
    for (const use of uses) {
      expect(use?.video ?? "off").toBe("off")
      expect(use?.contextOptions?.recordHar).toBeUndefined()
    }
  })

  it("ends the reporter list with the leak reporter", () => {
    expect(reporterEntries().at(-1)?.name).toBe(
      "./e2e/support/leak-reporter.ts",
    )
  })

  it("writes artifacts only where the leak scan looks", () => {
    const html = reporterEntries().find((entry) => entry.name === "html")

    expect(config.outputDir).toBe(TEST_RESULTS_DIR)
    expect(html?.options.outputFolder).toBe(HTML_REPORT_DIR)
    expect(E2E_ARTIFACT_DIRS).toContain(TEST_RESULTS_DIR)
    expect(E2E_ARTIFACT_DIRS).toContain(HTML_REPORT_DIR)
  })

  it("runs the e2e workflow without secrets and scans before upload", () => {
    const workflow = repoFile(".github/workflows/e2e.yml")
    const withoutComments = workflow.split("\n")
      .filter((line) => !line.trimStart().startsWith("#"))
      .join("\n")

    expect(withoutComments).not.toMatch(/secrets\./)
    expect(workflow).toContain("deno task e2e:scan")
    expect(workflow).toContain("steps.scan.outcome == 'success'")
  })

  it("keeps artifacts and env files out of git", () => {
    const ignored = repoFile(".gitignore").split("\n").map((line) =>
      line.trim()
    )

    for (const dir of E2E_ARTIFACT_DIRS) {
      expect(ignored).toContain(`${dir}/`)
    }
    expect(ignored).toContain(".env")
    expect(ignored).toContain(".env.*")
  })

  it("bounds memory: few workers and a hard cap on the e2e task", () => {
    expect(config.workers).toBe(e2eWorkers(process.env))
    expect(DEFAULT_E2E_WORKERS).toBeLessThanOrEqual(2)

    const tasks = JSON.parse(repoFile("deno.json")).tasks
    expect(tasks.e2e).toContain("e2e/run.ts")
  })
})

describe("e2e memory limits", () => {
  it("defaults to 2 workers and scales the cap with the worker count", () => {
    expect(e2eWorkers({})).toBe(2)
    expect(e2eWorkers({ E2E_WORKERS: "4" })).toBe(4)
    expect(e2eWorkers({ E2E_WORKERS: "zero" })).toBe(2)
    expect(memoryCap({})).toBe("3072M")
    expect(memoryCap({ E2E_WORKERS: "4" })).toBe("5120M")
  })

  it("accepts an explicit cap or off, and rejects nonsense", () => {
    expect(memoryCap({ E2E_MEMORY_MAX: "6g" })).toBe("6G")
    expect(memoryCap({ E2E_MEMORY_MAX: "off" })).toBeNull()
    expect(() => memoryCap({ E2E_MEMORY_MAX: "lots" })).toThrow(
      /E2E_MEMORY_MAX/,
    )
  })
})
