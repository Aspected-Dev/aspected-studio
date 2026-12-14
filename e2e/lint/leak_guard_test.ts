/**
 * Tests for the `leak-guard` lint plugin. Run with `deno task test:lint-rules`
 * (`Deno.lint.runPlugin` only works under `deno test`).
 */

import plugin from "./leak-guard.ts"

const SPEC = "/repo/e2e/specs/example.e2e.ts"
const SUPPORT = "/repo/e2e/support/helper.ts"

function ruleIds(source: string, file = SPEC): string[] {
  return Deno.lint.runPlugin(plugin, file, source).map((d) => d.id).sort()
}

function assertIds(actual: string[], expected: string[]) {
  const a = JSON.stringify(actual)
  const e = JSON.stringify([...expected].sort())
  if (a !== e) throw new Error(`Expected ${e}, got ${a}`)
}

// Secret-shaped strings are assembled at runtime so this file itself never
// contains one.
const BEARER = "Bearer " + "abcdef" + "0123456789"
const GITHUB = "gh" + "p_" + "a1B2".repeat(9)

Deno.test("allows a spec written the guarded way", () => {
  assertIds(
    ruleIds(`
      import { expect, test } from "../support/test.ts"
      test.use({ permissions: ["clipboard-read"] })
      test("connects", async ({ page, token }) => {
        await page.getByLabel("API token").fill(token)
        await page.getByLabel("API token").fill(\`\${token}-stale\`)
        await expect(page.getByText("Bearer $ASPECTED_TOKEN")).toBeVisible()
        await expect(page.getByText("Paste it as a Bearer token.")).toBeVisible()
      })
    `),
    [],
  )
})

Deno.test("use-guarded-test: rejects direct Playwright imports", () => {
  assertIds(ruleIds(`import { test } from "@playwright/test"`), [
    "leak-guard/use-guarded-test",
  ])
  assertIds(ruleIds(`import { chromium } from "npm:playwright@1"`), [
    "leak-guard/use-guarded-test",
  ])
})

Deno.test("no-env: rejects process.env, Deno.env and import.meta.env", () => {
  assertIds(ruleIds(`const a = process.env.ASPECTED_TOKEN`), [
    "leak-guard/no-env",
  ])
  assertIds(ruleIds(`const b = Deno.env.get("ASPECTED_TOKEN")`), [
    "leak-guard/no-env",
  ])
  assertIds(ruleIds(`const c = import.meta.env.VITE_X`), ["leak-guard/no-env"])
  assertIds(ruleIds(`const d = process["env"]`), ["leak-guard/no-env"])
})

Deno.test("no-token-literals: rejects hard-coded credentials", () => {
  assertIds(ruleIds(`const c = { apiToken: "abc" }`), [
    "leak-guard/no-token-literals",
  ])
  assertIds(ruleIds(`const c = { Authorization: \`x\` }`), [
    "leak-guard/no-token-literals",
  ])
  assertIds(ruleIds(`const c = { licenseKey: "abc" }`), [
    "leak-guard/no-token-literals",
  ])
  assertIds(ruleIds(`const h = "${BEARER}"`), [
    "leak-guard/no-token-literals",
  ])
  assertIds(ruleIds(`const h = \`${BEARER} and \${x}\``), [
    "leak-guard/no-token-literals",
  ])
  assertIds(ruleIds(`const t = "${GITHUB}"`), [
    "leak-guard/no-token-literals",
  ])
})

Deno.test("no-token-literals: allows fixture-derived values", () => {
  assertIds(ruleIds(`const c = { apiToken: token }`), [])
  assertIds(ruleIds(`const h = \`Bearer \${token}\``), [])
})

Deno.test("no-unsafe-capture: rejects capture APIs and artifact overrides", () => {
  const cases = [
    `await context.routeFromHAR("x.har")`,
    `await context.storageState({ path: "state.json" })`,
    `await page.screenshot()`,
    `await expect(page).toHaveScreenshot()`,
    `expect(x).toMatchSnapshot()`,
    `await context.tracing.start({})`,
    `test.use({ video: "on" })`,
    `test.use({ trace: "on" })`,
    `test.use({ storageState: "state.json" })`,
    `const o = { recordHar: { path: "x.har" } }`,
    `import { writeFileSync } from "node:fs"`,
  ]
  for (const source of cases) {
    const ids = ruleIds(source)
    if (!ids.includes("leak-guard/no-unsafe-capture")) {
      throw new Error(`Not flagged: ${source} (got ${JSON.stringify(ids)})`)
    }
  }
})

Deno.test("rules only apply to files under e2e/specs", () => {
  assertIds(
    ruleIds(
      `import { test } from "@playwright/test"
       const a = process.env.X
       await page.screenshot()`,
      SUPPORT,
    ),
    [],
  )
})
