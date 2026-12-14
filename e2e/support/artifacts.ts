/**
 * Where Playwright writes e2e output. Shared by the config, the leak reporter,
 * the scan CLI, and the policy test, so they always agree on what to scan.
 *
 * @module
 */

/** Per-test output: traces, screenshots, error context. */
export const TEST_RESULTS_DIR = "test-results"

/** HTML report, including copies of traces. */
export const HTML_REPORT_DIR = "playwright-report"

/** Blob report, used when merging sharded runs. */
export const BLOB_REPORT_DIR = "blob-report"

/** Every directory the leak scan covers. Relative to the repository root. */
export const E2E_ARTIFACT_DIRS: readonly string[] = [
  TEST_RESULTS_DIR,
  HTML_REPORT_DIR,
  BLOB_REPORT_DIR,
]
