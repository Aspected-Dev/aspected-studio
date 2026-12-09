/**
 * `deno lint` plugin that keeps e2e specs from handling or capturing secrets.
 *
 * Rules only apply to files under `e2e/specs/`:
 *
 * - `leak-guard/use-guarded-test`: import `test` and `expect` from
 *   `e2e/support/test.ts`, which adds the leak guard and network sandbox.
 * - `leak-guard/no-env`: no environment access, so a spec cannot pick up a
 *   real token or license from the shell or CI.
 * - `leak-guard/no-token-literals`: no hard-coded credentials or secret-shaped
 *   strings. Use the `token` fixture, a fresh canary per test.
 * - `leak-guard/no-unsafe-capture`: no HAR recording, saved browser state,
 *   screenshots, snapshots, tracing calls, artifact overrides, or direct file
 *   writes. Artifact policy lives only in `playwright.config.ts`, where every
 *   artifact lands in a directory the leak scan covers.
 *
 * @module
 */

import { SECRET_PATTERNS } from "../support/secret-patterns.ts"

const SPEC_PATH = /(^|[/\\])e2e[/\\]specs[/\\]/

const PLAYWRIGHT_IMPORT =
  /^(npm:)?(@playwright\/test|playwright(-core)?)(@[^/]*)?(\/.*)?$/

const FS_IMPORT = /^(node:)?fs(\/promises)?$/

const ENV_OWNERS = new Set(["process", "Deno"])

const CREDENTIAL_KEY =
  /^(api_?)?token$|^authorization$|^licen[cs]e(_?key)?$|^api_?key$|^secret$|^password$/i

const CAPTURE_CALLS = new Set([
  "routeFromHAR",
  "storageState",
  "screenshot",
  "toHaveScreenshot",
  "toMatchSnapshot",
  "tracing",
])

const CAPTURE_OPTIONS = new Set([
  "recordHar",
  "recordVideo",
  "storageState",
  "video",
  "trace",
  "screenshot",
])

type Node = Deno.lint.Node

function inSpec(context: Deno.lint.RuleContext): boolean {
  return SPEC_PATH.test(context.filename)
}

function keyName(node: Node): string | undefined {
  if (node.type === "Identifier") return node.name
  if (node.type === "Literal" && typeof node.value === "string") {
    return node.value
  }
  return undefined
}

function staticString(node: Node): string | undefined {
  if (node.type === "Literal" && typeof node.value === "string") {
    return node.value
  }
  if (node.type === "TemplateLiteral" && node.expressions.length === 0) {
    return node.quasis.map((quasi) => quasi.cooked ?? "").join("")
  }
  return undefined
}

function secretShape(text: string): string | undefined {
  for (const pattern of SECRET_PATTERNS) {
    for (const match of text.matchAll(pattern.regex)) {
      const credential = match[1] ?? match[0]
      if (!pattern.allow?.(credential)) return pattern.label
    }
  }
  return undefined
}

const plugin: Deno.lint.Plugin = {
  name: "leak-guard",
  rules: {
    "use-guarded-test": {
      create(context) {
        if (!inSpec(context)) return {}
        return {
          ImportDeclaration(node) {
            if (PLAYWRIGHT_IMPORT.test(node.source.value)) {
              context.report({
                node,
                message:
                  "Import test and expect from ../support/test.ts, not Playwright, so the leak guard and network sandbox run.",
              })
            }
          },
        }
      },
    },

    "no-env": {
      create(context) {
        if (!inSpec(context)) return {}
        return {
          MemberExpression(node) {
            const property = keyName(node.property)
            if (property !== "env") return
            const owner = node.object
            const fromRuntime = owner.type === "Identifier" &&
              ENV_OWNERS.has(owner.name)
            const fromImportMeta = owner.type === "MetaProperty"
            if (fromRuntime || fromImportMeta) {
              context.report({
                node,
                message:
                  "Specs must not read environment variables: that is how a real token or license would get into a test. Use fixtures from ../support/test.ts.",
              })
            }
          },
        }
      },
    },

    "no-token-literals": {
      create(context) {
        if (!inSpec(context)) return {}
        const checkText = (node: Node, text: string) => {
          const label = secretShape(text)
          if (label) {
            context.report({
              node,
              message:
                `This string looks like a secret (${label}). Never put credentials in a spec; use the token fixture.`,
            })
          }
        }
        return {
          Property(node) {
            const key = keyName(node.key)
            if (!key || !CREDENTIAL_KEY.test(key)) return
            if (staticString(node.value) !== undefined) {
              context.report({
                node,
                message:
                  `Do not hard-code "${key}". Use the token fixture (a fresh canary per test) instead.`,
              })
            }
          },
          Literal(node) {
            if (typeof node.value === "string") checkText(node, node.value)
          },
          TemplateElement(node) {
            checkText(node, node.cooked ?? node.raw)
          },
        }
      },
    },

    "no-unsafe-capture": {
      create(context) {
        if (!inSpec(context)) return {}
        return {
          ImportDeclaration(node) {
            if (FS_IMPORT.test(node.source.value)) {
              context.report({
                node,
                message:
                  "Specs must not write files: the leak scan only covers Playwright's artifact folders. Use testInfo.attach for text output.",
              })
            }
          },
          MemberExpression(node) {
            const property = keyName(node.property)
            if (property && CAPTURE_CALLS.has(property)) {
              context.report({
                node,
                message:
                  `"${property}" is not allowed in specs: it captures browser state or images the leak scan cannot check. Artifact policy lives in playwright.config.ts.`,
              })
            }
          },
          Property(node) {
            const key = keyName(node.key)
            if (key && CAPTURE_OPTIONS.has(key)) {
              context.report({
                node,
                message:
                  `Do not set "${key}" in a spec. Artifact policy lives only in playwright.config.ts.`,
              })
            }
          },
        }
      },
    },
  },
}

export default plugin
