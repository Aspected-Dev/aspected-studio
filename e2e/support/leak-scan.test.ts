import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { strToU8, zipSync } from "fflate"
import { afterEach, describe, expect, it } from "vitest"
import { newCanary } from "./canary.ts"
import {
  collectEnvSecrets,
  formatFindings,
  scanBytes,
  scanPaths,
  scanText,
  secretVariants,
} from "./leak-scan.ts"

// Secret-shaped strings are assembled at runtime so the repository itself
// never contains a literal that a secret scanner would flag.
const SECRET = ["s3cr3t", "Value", "-91f0c2"].join("")
const fakeGithubToken = () => "gh" + "p_" + "a1B2".repeat(9)
const fakeJwt = () =>
  [{ alg: "HS256" }, { sub: "e2e-user" }]
    .map((part) => btoa(JSON.stringify(part)).replaceAll("=", ""))
    .join(".") + ".c2lnbmF0dXJlLXZhbHVl"
const pemHeader = (kind: string) => "-----BEGIN " + kind + "-----"

describe("collectEnvSecrets", () => {
  it("picks secret-looking names and skips short or unrelated values", () => {
    const secrets = collectEnvSecrets({
      ASPECTED_TOKEN: SECRET,
      ASPECTED_LICENSE: SECRET + "-lic",
      MY_API_KEY: SECRET + "-key",
      SHORT_TOKEN: "abc",
      HOME: "/home/someone/very/long/path",
      EMPTY_SECRET: undefined,
    })

    expect(secrets.map((secret) => secret.label)).toEqual([
      "env:ASPECTED_TOKEN",
      "env:ASPECTED_LICENSE",
      "env:MY_API_KEY",
    ])
  })
})

describe("secretVariants", () => {
  it("includes raw, URL-encoded and JSON-escaped forms", () => {
    const value = 'tok/with "quotes"+plus'
    const variants = secretVariants(value)

    expect(variants).toContain(value)
    expect(variants).toContain(encodeURIComponent(value))
    expect(variants).toContain(JSON.stringify(value).slice(1, -1))
  })

  it("finds a secret base64-encoded at any offset inside a larger payload", () => {
    for (const prefix of ["", "u:", "us:", "user:"]) {
      const payload = btoa(`${prefix}${SECRET}:trailing`)
      const urlSafe = payload.replaceAll("+", "-").replaceAll("/", "_")
      const variants = secretVariants(SECRET)

      expect(variants.some((variant) => payload.includes(variant))).toBe(true)
      expect(variants.some((variant) => urlSafe.includes(variant))).toBe(true)
    }
  })
})

describe("scanText", () => {
  const secrets = [{ label: "env:ASPECTED_TOKEN", value: SECRET }]

  it("reports a known secret without ever including its value", () => {
    const findings = scanText(`header: Bearer ${SECRET}`, "trace.network", {
      secrets,
    })

    expect(findings).toContainEqual({
      label: "env:ASPECTED_TOKEN",
      location: "trace.network",
    })
    expect(JSON.stringify(findings)).not.toContain(SECRET)
    expect(formatFindings(findings)).not.toContain(SECRET)
  })

  it("flags secret-shaped text", () => {
    const labelsFor = (text: string) =>
      scanText(text, "file").map((finding) => finding.label)

    expect(labelsFor(pemHeader("RSA PRIVATE KEY"))).toEqual([
      "private-key-block",
    ])
    expect(labelsFor(pemHeader("ASPECTED LICENSE"))).toEqual(["license-block"])
    expect(labelsFor(`token=${fakeJwt()}`)).toEqual(["jwt"])
    expect(labelsFor(fakeGithubToken())).toEqual(["github-token"])
    expect(labelsFor("Authorization: Bearer abcdef0123456789")).toEqual([
      "bearer-credential",
    ])
  })

  it("allows canaries, the curl placeholder and prose", () => {
    expect(scanText(`Bearer ${newCanary()}`, "file")).toEqual([])
    expect(scanText('-H "Authorization: Bearer $ASPECTED_TOKEN"', "f"))
      .toEqual([])
    expect(scanText("Paste it as a Bearer token.", "file")).toEqual([])
  })
})

describe("scanBytes", () => {
  it("opens zip archives, including nested ones", () => {
    const inner = zipSync({ "trace.network": strToU8(`Bearer ${SECRET}`) })
    const outer = zipSync({
      "clean.txt": strToU8("nothing here"),
      "nested.zip": inner,
    })

    const findings = scanBytes(outer, "trace.zip", {
      secrets: [{ label: "env:ASPECTED_TOKEN", value: SECRET }],
    })

    expect(findings).toContainEqual({
      label: "env:ASPECTED_TOKEN",
      location: "trace.zip!nested.zip!trace.network",
    })
  })
})

describe("scanPaths", () => {
  let dir: string | undefined

  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true })
    dir = undefined
  })

  it("walks directories and skips missing ones", async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "leak-scan-"))
    await mkdir(path.join(dir, "deep", "er"), { recursive: true })
    await writeFile(path.join(dir, "clean.txt"), "all good")
    await writeFile(path.join(dir, "deep", "er", "leak.json"), SECRET)

    const findings = await scanPaths(
      [dir, path.join(dir, "does-not-exist")],
      { secrets: [{ label: "env:X_TOKEN", value: SECRET }] },
    )

    expect(findings).toEqual([{
      label: "env:X_TOKEN",
      location: path.join(dir, "deep", "er", "leak.json"),
    }])
  })
})

const base64 = (bytes: Uint8Array) => {
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

describe("embedded report data", () => {
  it("scans the base64 zip Playwright embeds in the HTML report", () => {
    // Same shape as Playwright's HTML reporter: a deflated zip of test JSON,
    // base64-encoded in a <template> at the end of index.html.
    const data = zipSync({
      "a1b2c3.json": strToU8(JSON.stringify({
        results: [{ errors: [{ message: `request failed for ${SECRET}` }] }],
      })),
    })
    const html = "<!DOCTYPE html><html><body><div id=root></div>" +
      '<template id="playwrightReportBase64">data:application/zip;base64,' +
      `${base64(data)}</template></body></html>`
    expect(html.includes(SECRET)).toBe(false)

    const findings = scanBytes(strToU8(html), "playwright-report/index.html", {
      secrets: [{ label: "env:ASPECTED_TOKEN", value: SECRET }],
    })

    expect(findings).toEqual([{
      label: "env:ASPECTED_TOKEN",
      location: "playwright-report/index.html!embedded-zip!a1b2c3.json",
    }])
    expect(JSON.stringify(findings)).not.toContain(SECRET)
  })

  it("reports an embedded blob it cannot open", () => {
    const html = "<template>data:application/zip;base64,UEsDBAo=</template>"

    expect(scanBytes(strToU8(html), "index.html")).toEqual([{
      label: "unreadable-archive",
      location: "index.html!embedded-zip",
    }])
  })
})

describe("collectEnvSecrets heuristics", () => {
  it("covers *_KEY, *_AUTH, *_PAT, DATABASE_URL and *_DSN", () => {
    const labels = collectEnvSecrets({
      ASPECTED_KEY: SECRET,
      PROXY_AUTH: SECRET,
      GH_PAT: SECRET,
      DATABASE_URL: `postgres://app:${SECRET}@db/app`,
      SENTRY_DSN: `https://${SECRET}@o1.ingest.example/1`,
    }).map((secret) => secret.label)

    expect(labels.sort()).toEqual([
      "env:ASPECTED_KEY",
      "env:DATABASE_URL",
      "env:GH_PAT",
      "env:PROXY_AUTH",
      "env:SENTRY_DSN",
    ])
  })

  it("does not treat common non-secret variables as secrets", () => {
    expect(collectEnvSecrets({
      SSH_AUTH_SOCK: "/run/user/1000/keyring/ssh",
      XAUTHORITY: "/run/user/1000/xauth_abc",
      PATH: "/usr/local/bin:/usr/bin:/bin",
      KEYBOARD_LAYOUT_NAME: "us-international",
    })).toEqual([])
  })

  it("trims values and also searches each line of a multi-line value", () => {
    const secrets = collectEnvSecrets({
      MULTI_SECRET:
        "\n  line-one-of-secret-aaaa\nshort\n  line-two-of-secret-bbbb  \n",
      PADDED_TOKEN: `  ${SECRET}  `,
    })

    expect(scanText("x line-two-of-secret-bbbb y", "f", { secrets }))
      .toEqual([{ label: "env:MULTI_SECRET", location: "f" }])
    expect(
      scanText("line-one-of-secret-aaaa line-two-of-secret-bbbb", "f", {
        secrets,
      }),
    ).toEqual([{ label: "env:MULTI_SECRET", location: "f" }])
    expect(scanText(`"${SECRET}"`, "f", { secrets }))
      .toEqual([{ label: "env:PADDED_TOKEN", location: "f" }])
    expect(scanText("short", "f", { secrets })).toEqual([])
  })
})
