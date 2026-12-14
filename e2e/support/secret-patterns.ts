/**
 * Secret-shaped text patterns, shared by the leak scanner and the e2e lint
 * plugin. Dependency-free on purpose, so the lint plugin can load it.
 *
 * @module
 */

import { CANARY_PREFIX } from "./canary.ts"

/** A text shape that indicates a secret, whatever its value. */
export type SecretPattern = {
  /** Safe name for reports. */
  label: string
  /** Global regex. Capture group 1, when present, is the credential part. */
  regex: RegExp
  /** Returns true for matches that are known to be harmless. */
  allow?: (credential: string) => boolean
}

/**
 * Secret-shaped text. Add the Aspected token and license formats here once
 * they are known.
 */
export const SECRET_PATTERNS: readonly SecretPattern[] = [
  {
    label: "private-key-block",
    regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/g,
  },
  {
    label: "license-block",
    regex: /-----BEGIN [A-Z0-9 ]*LICEN[CS]E[A-Z0-9 ]*-----/g,
  },
  {
    label: "jwt",
    regex: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
  },
  {
    label: "github-token",
    regex: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})/g,
  },
  {
    label: "bearer-credential",
    regex: /\bBearer\s+([A-Za-z0-9._~+/=-]{8,})/g,
    allow: (credential) => credential.startsWith(CANARY_PREFIX),
  },
]
