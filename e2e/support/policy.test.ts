import { existsSync, readdirSync, readFileSync } from "node:fs"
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

const WORKFLOW_DIR = ".github/workflows"
const workflowFiles = readdirSync(path.join(repoRoot, WORKFLOW_DIR))
  .filter((file) => /\.ya?ml$/.test(file))
const workflow = (file: string) => repoFile(`${WORKFLOW_DIR}/${file}`)

/** Drops full-line YAML comments, so prose about secrets does not count. */
const withoutComments = (text: string) =>
  text.split("\n").filter((line) => !line.trimStart().startsWith("#"))
    .join("\n")

const specFiles = readdirSync(path.join(repoRoot, "e2e/specs"))
  .filter((file) => file.endsWith(".ts"))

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

  it("runs every e2e workflow without secrets and scans before upload", () => {
    const e2eWorkflows = workflowFiles.filter((file) =>
      /deno task e2e(?![\w:-])/.test(withoutComments(workflow(file)))
    )
    expect(e2eWorkflows).toContain("e2e.yml")

    for (const file of e2eWorkflows) {
      const text = withoutComments(workflow(file))
      expect(text, file).not.toMatch(/\bsecrets\b/)
      expect(text, file).toContain("deno task e2e:scan")
      if (text.includes("upload-artifact")) {
        expect(text, file).toContain("steps.scan.outcome == 'success'")
      }
    }
  })

  it("fails CI when a test only passes on retry", () => {
    expect(config.failOnFlakyTests).toBe(Boolean(process.env.CI))
  })

  it("runs the lint-rule tests and both gitleaks scans in CI", () => {
    const ci = withoutComments(workflow("ci.yml"))
    expect(ci).toMatch(/run: deno task test:lint-rules/)

    // Each gitleaks command, including its backslash-continued lines.
    const scans = [
      ...ci.matchAll(/gitleaks"? (?:dir|git)\b(?:[^\n]*\\\n)*[^\n]*/g),
    ]
      .map((match) => match[0])
    expect(scans.some((scan) => /gitleaks"? dir/.test(scan))).toBe(true)
    expect(scans.some((scan) => /gitleaks"? git/.test(scan))).toBe(true)
    for (const scan of scans) expect(scan).toContain("--redact")
  })

  it("pins actions and Deno, and drops checkout credentials", () => {
    for (const file of workflowFiles) {
      const text = withoutComments(workflow(file))
      for (const [, action] of text.matchAll(/uses:\s*(\S+)/g)) {
        expect(action, file).toMatch(/@[0-9a-f]{40}$/)
      }
      for (const [, version] of text.matchAll(/deno-version:\s*(\S+)/g)) {
        expect(version, file).toMatch(/^v\d+\.\d+\.(x|\d+)$/)
      }
    }
    for (const file of ["ci.yml", "e2e.yml"]) {
      const text = workflow(file)
      const checkouts = text.match(/uses: actions\/checkout@/g) ?? []
      const dropped = text.match(/persist-credentials: false/g) ?? []
      expect(dropped.length, file).toBe(checkouts.length)
    }
    const dependabot = path.join(repoRoot, ".github/dependabot.yml")
    expect(existsSync(dependabot)).toBe(true)
    expect(readFileSync(dependabot, "utf8")).toContain("github-actions")
  })

  it("starts its own dev server on a port Vite does not pick by itself", () => {
    const server = config.webServer as {
      reuseExistingServer?: boolean
      url?: string
    }
    const port = Number(new URL(server.url ?? "").port)

    expect(server.reuseExistingServer).toBe(false)
    expect(port < 5173 || port > 5199).toBe(true)
  })

  it("keeps specs from switching off the guard", () => {
    for (const file of specFiles) {
      const text = repoFile(`e2e/specs/${file}`)
      // A bare ignore silences every rule, leak-guard ones included.
      expect(text, file).not.toMatch(/deno-lint-ignore(-file)?[ \t]*$/m)
      expect(text, file).not.toMatch(/deno-lint-ignore[^\n]*leak-guard\//)
      // Overriding the auto fixtures through test.extend or test.use.
      expect(text, file).not.toMatch(/\b(leakGuard|networkSandbox)\s*:/)
    }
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
