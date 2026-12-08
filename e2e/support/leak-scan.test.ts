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
