# Testing

Studio has two test layers:

| Layer              | Tool                     | Where                    | Task                        |
| ------------------ | ------------------------ | ------------------------ | --------------------------- |
| Unit and component | Vitest + Testing Library | next to source, `*.test` | `deno task test`            |
| Browser end-to-end | Playwright               | `e2e/specs/*.e2e.ts`     | `deno task e2e`             |
| e2e lint plugin    | `deno test`              | `e2e/lint/`              | `deno task test:lint-rules` |

Vitest conventions live in [Contributing](contributing.md) and
`.cursor/rules/testing.mdc`. This page covers the e2e suite and the guard that
keeps secrets out of it.

## Running e2e tests

```bash
deno task e2e:install      # once: downloads Chromium for Playwright
deno task e2e              # starts Vite on :5174 and runs every spec
deno task e2e --grep connection
deno task e2e:scan         # scans test output for secrets (CI runs this)
```

The HTML report lands in `playwright-report/`. Traces and screenshots of failed
tests land in `test-results/`. Both folders are git-ignored.

On Linux CI images, add system libraries with
`deno task e2e:install --with-deps`.

### Memory limits

Each Playwright worker runs its own Chromium and Deno process, so the worker
count drives memory use. Playwright's default (half the CPU cores) ran a 16-core
laptop out of memory, so the suite is bounded:

| Limit                      | Default                | Change with                |
| -------------------------- | ---------------------- | -------------------------- |
| Workers                    | 2                      | `E2E_WORKERS=4`            |
| Hard cap for the whole run | 1 GB + 1 GB per worker | `E2E_MEMORY_MAX=4G`, `off` |
| V8 heap per Deno process   | 1 GB                   | `DENO_V8_FLAGS`            |
| JS heap per Chromium page  | 512 MB                 | `e2e/support/resources.ts` |

A full run with 2 workers peaks at about 1.7 GB, so the default 3 GB cap has
headroom.

The hard cap applies on Linux with a systemd user session: `deno task e2e`
(`e2e/run.ts`) runs everything in a transient scope with `MemoryMax` and no
swap. If the run goes over, systemd stops only the test run and the task prints
a hint; the rest of the machine is left alone. On macOS, Windows, and CI there
is no hard cap; the worker count still bounds memory.

## Why e2e tests never touch real secrets

This repository is public. A test run produces artifacts (traces, screenshots,
HTML reports, logs) that end up in CI, and anyone signed in to GitHub can
download Actions artifacts of a public repository. Studio's only client-side
secret is the server's static API token. It is stored in browser storage, sent
as `Authorization: Bearer <token>` on every request, and could show up in the
DOM. The Aspected license lives on the server and never reaches Studio.

So the e2e suite is **mocked only**:

- Studio talks to an in-memory fake Aspected API on `http://aspected.test`,
  served through Playwright route interception. That host never resolves on a
  real network, so a test cannot reach a developer's own server.
- Every test gets a fresh **canary token**, a random fake such as
  `e2e-canary-token-<uuid>`. Real tokens and licenses never enter the suite.

Because nothing real exists to leak, the guard below is defense in depth. It
runs on every PR with canaries, so a change that _would_ leak a real token is
caught before a real token is ever involved.

## The leak guard

Four layers, each enforced by code rather than review:

1. **Runtime guard** (`e2e/support/test.ts`, automatic in every test). Fails the
   test if the canary shows up in page text, an attribute, a non-password input,
   the clipboard, the console, a dialog, a page error, or a test attachment, on
   any page the test opens (popups and new tabs included). A network sandbox
   fails the test if anything other than the app and the fake API is requested.
   Findings name the place, never the value.
2. **Lint plugin** (`e2e/lint/leak-guard.ts`, part of `deno task lint`). Applies
   to `e2e/specs/`:

   | Rule                           | Blocks                                                                                                          |
   | ------------------------------ | --------------------------------------------------------------------------------------------------------------- |
   | `leak-guard/use-guarded-test`  | Importing from `@playwright/test` directly; the guard would not run                                             |
   | `leak-guard/no-env`            | `process.env`, `Deno.env`, `import.meta.env`; the way a real secret would get in                                |
   | `leak-guard/no-token-literals` | Hard-coded `token`, `apiToken`, `Authorization`, license keys, `Bearer ...`, JWTs, and other secret shapes      |
   | `leak-guard/no-unsafe-capture` | HAR recording, saved browser state, screenshots, snapshots, tracing calls, artifact overrides, and `fs` imports |

3. **Artifact scan** (`e2e/support/leak-reporter.ts` and `deno task e2e:scan`).
   After a run, every file in `test-results/`, `playwright-report/` and
   `blob-report/` is scanned, including inside trace zips. It looks for values
   of secret-looking environment variables (names containing `TOKEN`, `LICENSE`,
   `SECRET`, `PASSWORD`, `API_KEY` and similar) in raw, URL, JSON and base64
   form, and for secret shapes such as private key blocks, JWTs, GitHub tokens
   and non-canary `Bearer` credentials. On a hit it prints where, deletes all
   artifacts, and fails. CI uploads the report only after the scan passes.
4. **Repository checks.** CI runs gitleaks (with `--redact`) over the tree. A
   policy test (`e2e/support/policy.test.ts`) fails if the e2e workflow
   references `secrets.`, if video or HAR recording is turned on, if the leak
   reporter is not the last reporter, or if artifact folders and `.env` files
   are not git-ignored.

Studio itself also masks the token: the Request Inspector's curl shows
`Bearer $ASPECTED_TOKEN` instead of the real value (see
[Indexes](indexes.md#request-inspector)). The `request-inspector` spec guards
that.

## Writing a spec

```ts
import { expect, test } from "../support/test.ts"

test("lists indexes", async ({ page, connect, aspected }) => {
  await connect() // saves a connection to the fake server, then opens "/"

  await expect(page.getByText("products", { exact: true })).toBeVisible()
  expect(aspected.requests.every((request) => request.authorized)).toBe(true)
})
```

Fixtures from `e2e/support/test.ts`:

| Fixture        | What it gives you                                                      |
| -------------- | ---------------------------------------------------------------------- |
| `token`        | This test's canary API token. Type it into fields; never invent one.   |
| `aspected`     | The `FakeAspected` instance: `requests`, `indexNames()`, `addIndex()`. |
| `connect()`    | Seeds a saved connection with the canary token and opens a path.       |
| `seed`         | Option: starting data. Default is `e2e/fixtures/catalog.ts`.           |
| `authRequired` | Option: whether the fake demands the token (default `true`).           |
| `leakGuard`    | `findings()` and `clear()`, for the guard's own self-test.             |

The fake validates every request and response against Studio's own Zod schemas
(`src/lib/aspected/types.ts`). When a new page needs an endpoint the fake does
not serve yet, add it to `e2e/support/fake-aspected.ts` and cover it in
`fake-aspected.test.ts`. Fixture data in `e2e/fixtures/` is written by hand;
never record it from a real server.

If the guard fires, the message says where the canary appeared. Treat it as a
product bug: a real token would have shown up in the same place.

## Future: a live tier

A suite against a real Aspected server (for licensed features or token auth) is
not built yet. When it is, live runs keep **text reports only**: traces,
screenshots and videos stay off, and the license or token comes from CI secrets
in a job that does not run for fork PRs. The artifact scan already covers any
secret passed in through the environment.

## Files

| Path                             | Role                                           |
| -------------------------------- | ---------------------------------------------- |
| `playwright.config.ts`           | Workers, artifacts, reporters, dev server      |
| `e2e/run.ts`                     | `deno task e2e`: memory caps around Playwright |
| `e2e/specs/`                     | Specs (`*.e2e.ts`)                             |
| `e2e/support/test.ts`            | Guarded `test`, fixtures, network sandbox      |
| `e2e/support/leak-observer.ts`   | In-page canary watcher                         |
| `e2e/support/fake-aspected.ts`   | In-memory Aspected API                         |
| `e2e/support/leak-scan.ts`       | Secret scanner shared by reporter and CLI      |
| `e2e/support/secret-patterns.ts` | Secret shapes; add Aspected formats here       |
| `e2e/support/resources.ts`       | Worker and memory limits                       |
| `e2e/lint/leak-guard.ts`         | Lint plugin for specs                          |
| `.github/workflows/e2e.yml`      | CI job: run, scan, then upload                 |
| `.gitleaks.toml`                 | Repository secret scan config                  |
