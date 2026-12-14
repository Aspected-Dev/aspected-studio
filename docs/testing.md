# Testing

Studio has three test layers:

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
deno task e2e              # starts Vite on :5317 and runs every spec
deno task e2e --grep connection
deno task e2e:scan         # scans test output for secrets (CI runs this)
```

The HTML report lands in `playwright-report/`. Traces and screenshots of failed
tests land in `test-results/`. Both folders are git-ignored.

The suite always starts its own Vite server on port 5317 and never reuses one
that is already running. Vite moves to 5174, 5175 and so on when 5173 is taken,
so a port in that range could belong to another dev server, and the suite would
quietly test the wrong app. If 5317 is busy, the run stops with an error
instead.

In CI, a failed test is retried once. If it then passes, the run still fails
(`failOnFlakyTests`), so a leak seen on only one attempt cannot turn CI green.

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

Four layers. The runtime guard, the artifact scan and the repository checks are
enforced by code. The lint plugin is advisory: it gives fast feedback on honest
mistakes, but it can be bypassed.

1. **Runtime guard** (`e2e/support/test.ts`, automatic in every test). Fails the
   test if this test's canary, or only its UUID part, shows up in:
   - page text, an attribute, or a non-password input
   - the page or frame URL
   - the clipboard (`writeText` and `write`)
   - the console, checked twice: Playwright's message text, and every argument
     serialized in full inside the page, so a token nested in an object, an
     array or an `Error` is still found
   - a dialog, a page error, or a test attachment

   It watches every page the test opens, popups and new tabs included. A network
   sandbox fails the test if anything other than the app and the fake API is
   requested. Findings name the place (such as `console.error` or `page URL`),
   never the value.
2. **Lint plugin** (`e2e/lint/leak-guard.ts`, part of `deno task lint`). Applies
   to `e2e/specs/`:

   | Rule                           | Blocks                                                                                                          |
   | ------------------------------ | --------------------------------------------------------------------------------------------------------------- |
   | `leak-guard/use-guarded-test`  | Importing from `@playwright/test` directly; the guard would not run                                             |
   | `leak-guard/no-env`            | `process.env`, `Deno.env`, `import.meta.env`; the way a real secret would get in                                |
   | `leak-guard/no-token-literals` | Hard-coded `token`, `apiToken`, `Authorization`, license keys, `Bearer ...`, JWTs, and other secret shapes      |
   | `leak-guard/no-unsafe-capture` | HAR recording, saved browser state, screenshots, snapshots, tracing calls, artifact overrides, and `fs` imports |

   The rules only look at syntax, so they catch mistakes, not intent. An alias,
   a `test.extend` override, a helper in `e2e/support/` or a `deno-lint-ignore`
   comment all get past them. The policy test (layer 4) catches the deliberate
   bypasses in specs, and review of `e2e/support/` covers the rest.
3. **Artifact scan** (`e2e/support/leak-reporter.ts` and `deno task e2e:scan`).
   After a run, every file in `test-results/`, `playwright-report/` and
   `blob-report/` is scanned as text. That includes every entry of a trace zip,
   and the test data Playwright embeds in `playwright-report/index.html` as a
   base64 zip (errors, stdout, step titles, text attachments). It looks for:
   - Values of secret-looking environment variables, in raw, URL, JSON and
     base64 form. A name counts if it contains `TOKEN`, `LICENSE`, `SECRET`,
     `PASSWORD`, `PASSWD`, `API_KEY`, `CREDENTIAL` or `PRIVATE_KEY`, ends in
     `_KEY`, `_AUTH`, `_PAT` or `_DSN`, or is `AUTH` or `DATABASE_URL`. Values
     are trimmed, and each line of a multi-line value (such as a PEM key) is
     also searched on its own. Values and lines shorter than 8 characters are
     skipped.
   - Secret shapes such as private key blocks, JWTs, GitHub tokens and
     non-canary `Bearer` credentials.

   On a hit it prints where, deletes all artifacts, and fails. Archives it
   cannot open and files over 256 MB count as hits. CI uploads the report only
   after `deno task e2e:scan` passes.
4. **Repository checks.**
   - CI runs gitleaks with `--redact` over the tree. On pull requests it also
     scans every commit in the PR (`origin/<base>..HEAD`), so a secret that was
     added and removed again is still caught before it stays in public history.
     The job log lists the file, line, commit and rule of each finding, never
     the value. A finding in an earlier commit of the PR is fixed by rewriting
     the branch so that no commit contains it, then force-pushing.
   - A policy test (`e2e/support/policy.test.ts`, part of `deno task test`)
     fails if:
     - a workflow that runs `deno task e2e` mentions `secrets` outside a
       comment, skips `deno task e2e:scan`, or uploads without waiting for it
     - video or HAR recording is on, or the leak reporter is not the last
       reporter
     - CI does not fail on flaky tests, does not run
       `deno task test:lint-rules`, or runs gitleaks without `--redact`
     - an action is not pinned to a commit SHA, Deno is not pinned to a minor
       version, or a checkout in `ci.yml` or `e2e.yml` keeps its git credentials
     - the dev server could be reused, or uses a port Vite picks by itself
     - a spec has a bare `deno-lint-ignore`, ignores a `leak-guard/` rule, or
       overrides the `leakGuard` or `networkSandbox` fixture
     - artifact folders or `.env` files are not git-ignored
   - Dependabot keeps the pinned actions up to date.

### What the guard cannot see

- **Images.** Screenshots of failed tests (PNG files) and the screencast frames
  inside traces are pixels, so text drawn on screen is not found there. The
  runtime guard checks the DOM that those images show.
- **The CI job log.** The `list` and `github` reporters print errors and test
  output while the tests run, before the scan. GitHub masks only values
  registered as secrets, and the e2e workflow has none. Vite copies browser
  console errors into its own log when it detects an AI agent; e2e runs switch
  that off (`STUDIO_E2E=1` in `playwright.config.ts`).
- **Secrets the scan does not know about.** A value in a variable with an
  ordinary name, one shorter than 8 characters, or one in another encoding (hex,
  compressed, encrypted) is found only if it matches a secret shape.
- **Bypasses in support code.** The lint rules and the policy test look at
  specs. Changes to `e2e/support/`, `e2e/lint/` and `playwright.config.ts` need
  careful review.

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
(`src/lib/aspected/types.ts`), and it is strict: a request to a route it does
not serve, or with a body that does not match the schema, fails the test with a
message such as `GET /x: no route`. Domain errors, such as an index or document
that does not exist, are ordinary 404 responses and do not fail the test. When a
new page needs an endpoint the fake does not serve yet, add it to
`e2e/support/fake-aspected.ts` and cover it in `fake-aspected.test.ts`. Fixture
data in `e2e/fixtures/` is written by hand; never record it from a real server.

If the guard fires, the message says where the canary appeared. Treat it as a
product bug: a real token would have shown up in the same place.

## Future: a live tier

A suite against a real Aspected server (for licensed features or token auth) is
not built yet. The mocked suite's guard does not make a live run safe on its
own: it cannot see screenshots or the CI job log (see
[What the guard cannot see](#what-the-guard-cannot-see)). A live tier must start
from these requirements:

- **A separate workflow** that never runs for pull requests from forks. Do not
  add secrets to `e2e.yml`; the policy test forbids it.
- **A GitHub environment with required reviewers**, holding the token and
  license, so every run is approved by a maintainer.
- **A dedicated low-privilege token** for a server that holds only test data,
  never a personal or production token.
- **Text reporters only**: no HTML report, traces, screenshots or video, and no
  uploaded artifacts other than text the scan has passed.
- **CI log masking for transformed values.** Register the secret with
  `::add-mask::` in its raw form and in the encoded forms the scanner searches
  for (base64, URL, JSON), because GitHub masks only exact matches.

## Files

| Path                             | Role                                           |
| -------------------------------- | ---------------------------------------------- |
| `playwright.config.ts`           | Workers, artifacts, reporters, dev server      |
| `e2e/run.ts`                     | `deno task e2e`: memory caps around Playwright |
| `e2e/specs/`                     | Specs (`*.e2e.ts`)                             |
| `e2e/support/test.ts`            | Guarded `test`, fixtures, network sandbox      |
| `e2e/support/leak-observer.ts`   | In-page canary watcher                         |
| `e2e/support/fake-aspected.ts`   | In-memory Aspected API, strict about contracts |
| `e2e/support/leak-scan.ts`       | Secret scanner shared by reporter and CLI      |
| `e2e/support/secret-patterns.ts` | Secret shapes; add Aspected formats here       |
| `e2e/support/resources.ts`       | Worker and memory limits                       |
| `e2e/lint/leak-guard.ts`         | Lint plugin for specs                          |
| `.github/workflows/e2e.yml`      | CI job: run, scan, then upload                 |
| `.github/dependabot.yml`         | Updates for the SHA-pinned actions             |
| `.gitleaks.toml`                 | Repository secret scan config                  |
