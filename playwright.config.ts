import process from "node:process"
import { defineConfig, devices } from "@playwright/test"
import { HTML_REPORT_DIR, TEST_RESULTS_DIR } from "./e2e/support/artifacts.ts"
import { e2eWorkers, RENDERER_HEAP_MB } from "./e2e/support/resources.ts"

/**
 * Browser e2e tests against an in-memory fake Aspected API.
 *
 * No real server, token, or license is ever involved. See docs/testing.md for
 * the leak guard this config is part of. Keep `video` off and do not record
 * HAR files: `e2e/support/policy.test.ts` enforces both.
 *
 * Run it through `deno task e2e` (`e2e/run.ts`), which also puts a hard memory
 * cap on the whole run.
 */
// Vite takes 5173 and moves up (5174, 5175, ...) when it is busy, so another
// dev server often sits on those ports. Use one it never picks by itself, and
// never reuse a running server: the suite must test this checkout.
const port = 5317
const baseURL = `http://localhost:${port}`
const ci = Boolean(process.env.CI)

// Each worker runs its own Chromium, so this bounds memory use. See
// e2e/support/resources.ts for the numbers; override with E2E_WORKERS.
const workers = e2eWorkers(process.env)

export default defineConfig({
  testDir: "e2e/specs",
  testMatch: "**/*.e2e.ts",
  outputDir: TEST_RESULTS_DIR,
  fullyParallel: true,
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  // A leak seen on the first attempt but not on the retry must still fail CI.
  failOnFlakyTests: ci,
  workers,
  // The leak reporter must stay last so it scans the finished HTML report.
  reporter: [
    [ci ? "github" : "list"],
    ["html", { outputFolder: HTML_REPORT_DIR, open: "never" }],
    ["./e2e/support/leak-reporter.ts"],
  ],
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
  },
  projects: [{
    name: "chromium",
    use: {
      ...devices["Desktop Chrome"],
      launchOptions: {
        args: [`--js-flags=--max-old-space-size=${RENDERER_HEAP_MB}`],
      },
    },
  }],
  webServer: {
    command: `deno task dev --port ${port} --strictPort`,
    url: baseURL,
    reuseExistingServer: false,
    // Stops Vite from copying browser console output into the job log.
    env: { STUDIO_E2E: "1" },
    timeout: 120_000,
  },
})
