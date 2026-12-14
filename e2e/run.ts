/**
 * Runs the Playwright e2e suite with bounded memory. This is `deno task e2e`.
 *
 * - Caps the V8 heap of every Deno process in the run (runner, workers, Vite)
 *   through `DENO_V8_FLAGS`, unless you set that yourself.
 * - On Linux with a systemd user session, runs everything inside a transient
 *   scope with a hard `MemoryMax` and no swap. If the run goes over, only the
 *   test run is stopped; the rest of the machine is left alone.
 * - Elsewhere (macOS, Windows, CI without a user session) it runs without the
 *   hard cap; the worker count in `playwright.config.ts` still bounds memory.
 *
 * Arguments are passed on to `playwright test`, for example
 * `deno task e2e --grep connection`.
 *
 * Environment:
 * - `E2E_WORKERS`: Playwright workers (default 2).
 * - `E2E_MEMORY_MAX`: hard cap such as `4G`, or `off` (default scales with
 *   workers).
 *
 * @module
 */

import { DENO_HEAP_MB, memoryCap } from "./support/resources.ts"

const cap = memoryCap(Deno.env.toObject())
const playwright = [
  Deno.execPath(),
  "run",
  "-A",
  "npm:@playwright/test",
  "test",
  ...Deno.args,
]

let command = playwright
if (cap && await systemdScopeAvailable()) {
  command = [
    "systemd-run",
    "--user",
    "--scope",
    "--quiet",
    "-p",
    `MemoryMax=${cap}`,
    "-p",
    "MemorySwapMax=0",
    "-p",
    "OOMPolicy=stop",
    "--",
    ...playwright,
  ]
  console.error(
    `e2e: memory capped at ${cap} for the whole run ` +
      `(E2E_MEMORY_MAX to change, "off" to disable).`,
  )
} else if (cap) {
  console.error(
    "e2e: no systemd user session, so no hard memory cap. " +
      "E2E_WORKERS still bounds memory use.",
  )
}

const status = await new Deno.Command(command[0], {
  args: command.slice(1),
  env: {
    DENO_V8_FLAGS: Deno.env.get("DENO_V8_FLAGS") ??
      `--max-old-space-size=${DENO_HEAP_MB}`,
  },
  stdin: "inherit",
  stdout: "inherit",
  stderr: "inherit",
}).spawn().status

if (cap && status.signal) {
  console.error(
    `e2e: the run was stopped by ${status.signal}. If it went over the ` +
      `${cap} memory cap, lower E2E_WORKERS or raise E2E_MEMORY_MAX.`,
  )
}
Deno.exit(status.code)

/** True when `systemd-run --user --scope` can apply a memory limit here. */
async function systemdScopeAvailable(): Promise<boolean> {
  if (Deno.build.os !== "linux") return false
  try {
    const probe = await new Deno.Command("systemd-run", {
      args: ["--user", "--scope", "--quiet", "-p", "MemoryMax=64M", "true"],
      stdout: "null",
      stderr: "null",
    }).output()
    return probe.success
  } catch {
    return false
  }
}
