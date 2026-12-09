/**
 * The only `test` and `expect` e2e specs may import (enforced by the
 * `leak-guard` lint plugin).
 *
 * Every test automatically gets:
 *
 * - `token`: a fresh canary API token. Never a real one.
 * - `aspected`: an in-memory fake Aspected server on {@link FAKE_ASPECTED_ORIGIN}
 *   that requires that token.
 * - A network sandbox: any request that is not for the app itself or the fake
 *   is aborted and fails the test, so nothing can reach a real server.
 * - A leak guard: if the canary token (its prefix, or its bare UUID) ever shows
 *   up in page text, an attribute, a non-password input, the clipboard, the
 *   console (arguments checked in full), a dialog, a page error, a page URL, or
 *   a test attachment, the test fails. It watches every page in the test's
 *   browser context, popups included. Findings name the place, never the
 *   value.
 *
 * @module
 */

import {
  type BrowserContext,
  expect,
  type Page,
  test as base,
} from "@playwright/test"
import {
  CONNECTIONS_STORAGE_KEY,
  LAST_CONNECTION_ID_KEY,
} from "../../src/lib/aspected/connection.ts"
import { catalogSeed } from "../fixtures/catalog.ts"
import { attachmentLeaks } from "./attachments.ts"
import { canaryNeedles, newCanary } from "./canary.ts"
import {
  FAKE_ASPECTED_ORIGIN,
  FakeAspected,
  type FakeAspectedSeed,
} from "./fake-aspected.ts"
import { installLeakObserver } from "./leak-observer.ts"

export { expect }
export { FAKE_ASPECTED_ORIGIN }

/** Leak guard handle, for tests that need to inspect it directly. */
export type LeakGuard = {
  /** Places where a canary was seen so far in this test. */
  findings(): Promise<string[]>
  /** Forgets findings so far. Only the guard self-test should need this. */
  clear(): Promise<void>
}

/** Options for {@link E2eFixtures.connect}. */
export type ConnectOptions = {
  /** Path to open once connected. Defaults to `/`. */
  path?: string
  /** Connection name shown in the UI. */
  name?: string
}

/** Fixtures available to every e2e test. */
export type E2eFixtures = {
  /** Data the fake server starts with. Override with `test.use({ seed })`. */
  seed: FakeAspectedSeed
  /** Whether the fake requires the token. Override with `test.use`. */
  authRequired: boolean
  /** Fresh canary API token for this test. */
  token: string
  /** The fake Aspected server for this test. */
  aspected: FakeAspected
  /**
   * Saves a connection to the fake server (with the canary token) in browser
   * storage, as the connection dialog would, then opens the app.
   */
  connect: (options?: ConnectOptions) => Promise<void>
  /** Leak guard for this test. Runs automatically. */
  leakGuard: LeakGuard
  /** Network sandbox for this test. Runs automatically. */
  networkSandbox: void
}

const LEAK_BINDING = "__e2eLeak"
const E2E_CONNECTION_ID = "e2e-fake-aspected"

/** Playwright `test` with the e2e guard fixtures. */
export const test = base.extend<E2eFixtures>({
  seed: [catalogSeed, { option: true }],
  authRequired: [true, { option: true }],

  // deno-lint-ignore no-empty-pattern
  token: async ({}, use) => {
    await use(newCanary("token"))
  },

  networkSandbox: [async ({ context, baseURL }, use, testInfo) => {
    const allowed = new Set([new URL(baseURL ?? "http://localhost").origin])
    const blocked: string[] = []

    await context.route("**/*", async (route) => {
      const url = new URL(route.request().url())
      if (allowed.has(url.origin) && !url.pathname.startsWith("/api")) {
        await route.fallback()
        return
      }
      blocked.push(`${route.request().method()} ${url.origin}${url.pathname}`)
      await route.abort("blockedbyclient")
    })

    await use()

    if (blocked.length > 0) {
      throw new Error(
        `Network sandbox blocked requests outside the app and the fake ` +
          `Aspected server in "${testInfo.title}":\n  - ` +
          blocked.join("\n  - "),
      )
    }
  }, { auto: true }],

  aspected: async ({ context, seed, token, authRequired }, use) => {
    const fake = new FakeAspected({
      ...seed,
      token: authRequired ? token : undefined,
    })

    // Registered after the sandbox, so it runs first for the fake origin.
    await context.route(`${FAKE_ASPECTED_ORIGIN}/**`, async (route) => {
      const request = route.request()
      await route.fulfill(fake.handle({
        method: request.method(),
        url: request.url(),
        headers: await request.allHeaders(),
        body: request.postData(),
      }))
    })

    await use(fake)

    expect(fake.problems, "fake Aspected contract violations").toEqual([])
  },

  connect: async ({ context, page, token, aspected: _ }, use) => {
    await use(async (options = {}) => {
      const connection = {
        id: E2E_CONNECTION_ID,
        name: options.name ?? "E2E fake",
        baseUrl: FAKE_ASPECTED_ORIGIN,
        apiToken: token,
      }
      await context.addInitScript(
        ({ connectionsKey, lastKey, connection }) => {
          // Seed once per tab, so a test can still change or remove it.
          if (sessionStorage.getItem("e2e-seeded")) return
          sessionStorage.setItem("e2e-seeded", "1")
          localStorage.setItem(connectionsKey, JSON.stringify([connection]))
          localStorage.setItem(lastKey, connection.id)
        },
        {
          connectionsKey: CONNECTIONS_STORAGE_KEY,
          lastKey: LAST_CONNECTION_ID_KEY,
          connection,
        },
      )
      await page.goto(options.path ?? "/")
    })
  },

  leakGuard: [async ({ context, page, token }, use, testInfo) => {
    const needles = canaryNeedles(token)
    const findings: string[] = []
    const record = (where: string) => {
      if (!findings.includes(where)) findings.push(where)
    }

    await context.exposeBinding(
      LEAK_BINDING,
      (_source, where: string) => record(where),
    )
    await context.addInitScript(installLeakObserver, {
      needles,
      binding: LEAK_BINDING,
    })
    // Every page in the context, including popups and tabs opened later.
    for (const open of context.pages()) watchPageEvents(open, needles, record)
    context.on("page", (opened) => watchPageEvents(opened, needles, record))

    const guard: LeakGuard = {
      findings: async () => {
        await collectFromPages(context, record)
        const fromAttachments = attachmentLeaks(testInfo.attachments, needles)
        return [...findings, ...fromAttachments]
      },
      clear: async () => {
        findings.length = 0
        await page.evaluate(() => {
          const w = window as unknown as { __e2eLeakQueue?: string[] }
          w.__e2eLeakQueue = []
        }).catch(() => {})
      },
    }

    await use(guard)

    await collectFromPages(context, record)
    for (const where of attachmentLeaks(testInfo.attachments, needles)) {
      record(where)
    }

    if (findings.length > 0) {
      throw new Error(
        "Leak guard: the canary API token was exposed. A real token would " +
          "have leaked the same way. Found in:\n  - " + findings.join("\n  - "),
      )
    }
  }, { auto: true }],
})

function watchPageEvents(
  page: Page,
  needles: readonly string[],
  record: (where: string) => void,
) {
  const hit = (text: string) => needles.some((needle) => text.includes(needle))
  // Playwright's console text is a shallow preview; the in-page observer
  // checks nested arguments in full. This catches what reaches Playwright.
  page.on("console", (message) => {
    if (hit(message.text())) record(`console.${message.type()}`)
  })
  page.on("pageerror", (error) => {
    if (hit(`${error.message}\n${error.stack ?? ""}`)) record("page error")
  })
  page.on("dialog", async (dialog) => {
    if (hit(dialog.message())) record("dialog message")
    await dialog.dismiss()
  })
  page.on("framenavigated", (frame) => {
    if (hit(frame.url())) {
      record(frame === page.mainFrame() ? "page URL" : "frame URL")
    }
  })
}

async function collectFromPages(
  context: BrowserContext,
  record: (where: string) => void,
) {
  for (const open of context.pages()) await collectFromPage(open, record)
}

async function collectFromPage(page: Page, record: (where: string) => void) {
  if (page.isClosed()) return
  const found = await page.evaluate(() => {
    const w = window as unknown as {
      __e2eLeakScan?: () => string[]
      __e2eLeakQueue?: string[]
    }
    return [...(w.__e2eLeakScan?.() ?? []), ...(w.__e2eLeakQueue ?? [])]
  }).catch(() => [] as string[])
  for (const where of found) record(where)
}

/** Re-exported for specs that need to type a helper parameter. */
export type { BrowserContext, Page }
