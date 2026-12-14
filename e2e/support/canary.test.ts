import { describe, expect, it } from "vitest"
import { CANARY_PREFIX, canaryNeedles, isCanary, newCanary } from "./canary.ts"

describe("canary", () => {
  it("creates unique values that end in a UUID", () => {
    const a = newCanary("token")
    const b = newCanary("token")

    expect(a).not.toBe(b)
    expect(isCanary(a)).toBe(true)
    expect(a.slice(-36)).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/)
  })

  it("looks for the prefix and for the bare UUID", () => {
    const token = newCanary("token")

    expect(canaryNeedles(token)).toEqual([CANARY_PREFIX, token.slice(-36)])
  })
})
