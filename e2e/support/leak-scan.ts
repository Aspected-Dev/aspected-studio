/**
 * Secret scanner for e2e output.
 *
 * Shared by the fixture hygiene test, the Playwright leak reporter, and the
 * `deno task e2e:scan` CLI. It looks for two things:
 *
 * 1. Known secret values, taken from secret-looking environment variables, in
 *    several encodings.
 * 2. Secret-shaped text, such as private key blocks, JWTs, GitHub tokens, and
 *    `Bearer` credentials that are not canaries.
 *
 * Findings name the secret and where it was found, never the secret itself, so
 * printing them in a public CI log is safe.
 *
 * @module
 */

import { readdir, readFile, stat } from "node:fs/promises"
import path from "node:path"
import { unzipSync } from "fflate"
import { SECRET_PATTERNS, type SecretPattern } from "./secret-patterns.ts"

export { SECRET_PATTERNS, type SecretPattern }

/** Where a secret was found. Deliberately never includes the secret value. */
export type LeakFinding = {
  /** Which secret or pattern matched, e.g. `env:ASPECTED_TOKEN` or `jwt`. */
  label: string
  /** File path, `file!zip-entry`, or another description of the place. */
  location: string
}

/** A known secret value to search for. */
export type SecretValue = {
  /** Safe name for reports, e.g. `env:ASPECTED_TOKEN`. */
  label: string
  /** The secret itself. Never printed. */
  value: string
}

/**
 * Environment variable names that are treated as holding secrets. The suffix
 * patterns are anchored so names like `SSH_AUTH_SOCK` or `KEYBOARD_LAYOUT` do
 * not count.
 */
export const SECRET_ENV_NAME = new RegExp(
  [
    "TOKEN",
    "LICEN[CS]E",
    "SECRET",
    "PASSWORD",
    "PASSWD",
    "API_?KEY",
    "CREDENTIAL",
    "PRIVATE_KEY",
    "_KEY$",
    "(^|_)AUTH$",
    "_PAT$",
    "^DATABASE_URL$",
    "_DSN$",
  ].join("|"),
  "i",
)

/** Shorter values are ignored: they match too much to be useful. */
export const MIN_SECRET_LENGTH = 8

/** Files larger than this are not scanned and are reported instead. */
export const MAX_SCAN_BYTES = 256 * 1024 * 1024

/** Matches `data:application/zip;base64,...` runs, such as the HTML report's. */
const EMBEDDED_ZIP = /data:application\/zip;base64,([A-Za-z0-9+/=\s]+)/g

/**
 * Collects secret values from environment variables with secret-looking
 * names.
 *
 * Values are trimmed. A multi-line value (a PEM key, a JSON credential) also
 * yields one entry per line, so a leak of part of it is still found. Values
 * and lines shorter than {@link MIN_SECRET_LENGTH} are skipped.
 *
 * @param env Variables to inspect, e.g. `process.env`.
 * @returns Entries labelled `env:<NAME>`; one variable can yield several.
 */
export function collectEnvSecrets(
  env: Record<string, string | undefined>,
): SecretValue[] {
  const secrets: SecretValue[] = []
  for (const [name, raw] of Object.entries(env)) {
    if (!raw || !SECRET_ENV_NAME.test(name)) continue
    const value = raw.trim()
    const parts = new Set([value])
    if (value.includes("\n")) {
      for (const line of value.split(/\r?\n/)) parts.add(line.trim())
    }
    for (const part of parts) {
      if (part.length >= MIN_SECRET_LENGTH) {
        secrets.push({ label: `env:${name}`, value: part })
      }
    }
  }
  return secrets
}

/**
 * Lists the encodings a secret may appear in: raw, URL-encoded, JSON-escaped,
 * and base64 or base64url at every byte alignment.
 *
 * @param value The secret.
 * @returns Distinct substrings to search for. Every one is at least
 *   {@link MIN_SECRET_LENGTH} long.
 */
export function secretVariants(value: string): string[] {
  const variants = new Set<string>([value])
  variants.add(encodeURIComponent(value))
  variants.add(JSON.stringify(value).slice(1, -1))

  const bytes = new TextEncoder().encode(value)
  for (let offset = 0; offset < 3; offset++) {
    const padded = new Uint8Array(offset + bytes.length)
    padded.set(bytes, offset)
    const encoded = toBase64(padded)
    // Keep only characters whose bits all come from the secret, so the
    // variant still matches when the secret is base64-encoded in the middle
    // of a larger payload.
    const start = Math.ceil((offset * 8) / 6)
    const end = Math.floor((padded.length * 8) / 6)
    const core = encoded.slice(start, end)
    variants.add(core)
    variants.add(core.replaceAll("+", "-").replaceAll("/", "_"))
  }

  return [...variants].filter((variant) => variant.length >= MIN_SECRET_LENGTH)
}

/** Options for {@link scanText} and friends. */
export type ScanOptions = {
  /** Known secret values to look for. */
  secrets?: readonly SecretValue[]
  /** Secret shapes to look for. Defaults to {@link SECRET_PATTERNS}. */
  patterns?: readonly SecretPattern[]
}

/**
 * Scans a string for secrets.
 *
 * @param text Text to scan.
 * @param location Label for any finding, e.g. a file path.
 * @param options Secrets and patterns to look for.
 * @returns One finding per matching secret or pattern.
 */
export function scanText(
  text: string,
  location: string,
  options: ScanOptions = {},
): LeakFinding[] {
  const findings: LeakFinding[] = []

  const matched = new Set<string>()
  for (const secret of options.secrets ?? []) {
    if (matched.has(secret.label)) continue
    if (secretVariants(secret.value).some((v) => text.includes(v))) {
      matched.add(secret.label)
      findings.push({ label: secret.label, location })
    }
  }

  for (const pattern of options.patterns ?? SECRET_PATTERNS) {
    for (const match of text.matchAll(pattern.regex)) {
      const credential = match[1] ?? match[0]
      if (pattern.allow?.(credential)) continue
      findings.push({ label: pattern.label, location })
      break
    }
  }

  return findings
}

/**
 * Scans raw bytes. Zip archives such as Playwright traces are opened and every
 * entry is scanned, including nested archives. Text that embeds a zip as a
 * base64 data URL is scanned too, which is how Playwright stores the test
 * data (errors, stdout, step titles) inside `playwright-report/index.html`.
 *
 * @param bytes File contents.
 * @param location Label for any finding.
 * @param options Secrets and patterns to look for.
 */
export function scanBytes(
  bytes: Uint8Array,
  location: string,
  options: ScanOptions = {},
): LeakFinding[] {
  if (isZip(bytes)) {
    let entries: Record<string, Uint8Array>
    try {
      entries = unzipSync(bytes)
    } catch {
      return [{ label: "unreadable-archive", location }]
    }
    return Object.entries(entries).flatMap(([name, entry]) =>
      scanBytes(entry, `${location}!${name}`, options)
    )
  }
  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes)
  const findings = scanText(text, location, options)
  for (const [, payload] of text.matchAll(EMBEDDED_ZIP)) {
    const embedded = `${location}!embedded-zip`
    let decoded: Uint8Array
    try {
      decoded = fromBase64(payload.replace(/\s+/g, ""))
    } catch {
      findings.push({ label: "unreadable-archive", location: embedded })
      continue
    }
    findings.push(...scanBytes(decoded, embedded, options))
  }
  return findings
}

/**
 * Recursively scans every file under the given directories. Missing
 * directories are skipped.
 *
 * @param dirs Directories to scan, e.g. `test-results` and
 *   `playwright-report`.
 * @param options Secrets and patterns to look for.
 */
export async function scanPaths(
  dirs: readonly string[],
  options: ScanOptions = {},
): Promise<LeakFinding[]> {
  const findings: LeakFinding[] = []
  for (const dir of dirs) {
    for (const file of await listFiles(dir)) {
      const info = await stat(file)
      if (info.size > MAX_SCAN_BYTES) {
        findings.push({ label: "too-large-to-scan", location: file })
        continue
      }
      findings.push(...scanBytes(await readFile(file), file, options))
    }
  }
  return findings
}

/**
 * Formats findings for a log. Safe to print: values are never included.
 *
 * @param findings Findings to format.
 */
export function formatFindings(findings: readonly LeakFinding[]): string {
  return findings
    .map((finding) => `  - ${finding.label} in ${finding.location}`)
    .join("\n")
}

async function listFiles(target: string): Promise<string[]> {
  let info
  try {
    info = await stat(target)
  } catch {
    return []
  }
  if (info.isFile()) return [target]
  if (!info.isDirectory()) return []

  const entries = await readdir(target, { withFileTypes: true })
  const nested = await Promise.all(
    entries.map((entry) => listFiles(path.join(target, entry.name))),
  )
  return nested.flat()
}

function isZip(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b &&
    bytes[2] === 0x03 && bytes[3] === 0x04
}

function fromBase64(encoded: string): Uint8Array {
  const binary = atob(encoded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function toBase64(bytes: Uint8Array): string {
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}
