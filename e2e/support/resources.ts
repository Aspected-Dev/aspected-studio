/**
 * Memory limits for the e2e run. Shared by `playwright.config.ts` and the
 * `e2e/run.ts` wrapper so both agree on the numbers.
 *
 * Each Playwright worker runs its own Chromium plus a Deno worker process, so
 * the worker count drives memory use. Measured peak for the whole run (Vite,
 * runner, 2 workers and their browsers) was about 1.7 GB. Playwright's default
 * worker count (half the CPU cores) ran a 16-core, 14 GB laptop out of memory.
 *
 * @module
 */

/** Default Playwright worker count. Override with `E2E_WORKERS`. */
export const DEFAULT_E2E_WORKERS = 2

/** Memory cap for everything that is not a worker: Vite and the runner. */
export const BASE_MEMORY_MB = 1024

/** Extra memory cap per worker: one Chromium plus one Deno worker. */
export const MEMORY_PER_WORKER_MB = 1024

/** V8 heap limit for every Deno process in the run (`DENO_V8_FLAGS`). */
export const DENO_HEAP_MB = 1024

/** JS heap limit for each Chromium renderer. The app needs far less. */
export const RENDERER_HEAP_MB = 512

type Env = Record<string, string | undefined>

/**
 * Worker count for this run.
 *
 * @param env Environment, read for `E2E_WORKERS`.
 * @returns A positive integer, {@link DEFAULT_E2E_WORKERS} when unset or
 *   invalid.
 */
export function e2eWorkers(env: Env): number {
  const parsed = Number.parseInt(env.E2E_WORKERS ?? "", 10)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : DEFAULT_E2E_WORKERS
}

/**
 * Hard memory cap for the whole run, as a systemd `MemoryMax=` value.
 *
 * `E2E_MEMORY_MAX` overrides it (for example `4G` or `3500M`), and `off`
 * disables it. Otherwise it scales with the worker count.
 *
 * @param env Environment, read for `E2E_MEMORY_MAX` and `E2E_WORKERS`.
 * @returns The cap, or `null` when disabled.
 * @throws When `E2E_MEMORY_MAX` is not a size such as `4G`.
 */
export function memoryCap(env: Env): string | null {
  const explicit = env.E2E_MEMORY_MAX?.trim()
  if (explicit?.toLowerCase() === "off") return null
  if (explicit) {
    if (!/^\d+[KMGT]?$/i.test(explicit)) {
      throw new Error(
        `E2E_MEMORY_MAX must be a size such as 4G or 3500M, or "off". Got "${explicit}".`,
      )
    }
    return explicit.toUpperCase()
  }
  return `${BASE_MEMORY_MB + MEMORY_PER_WORKER_MB * e2eWorkers(env)}M`
}
