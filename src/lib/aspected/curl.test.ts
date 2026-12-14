import { describe, expect, it } from "vitest"
import { buildCurlCommand, CURL_TOKEN_ENV } from "./curl.ts"

describe("buildCurlCommand", () => {
  it("builds a GET without a body", () => {
    expect(
      buildCurlCommand({
        method: "GET",
        url: "http://localhost:8080/indexes",
      }),
    ).toBe("curl 'http://localhost:8080/indexes'")
  })

  it("includes method, JSON body, and headers", () => {
    const command = buildCurlCommand({
      method: "PUT",
      url: "http://localhost:8080/indexes/products",
      headers: { Authorization: "Bearer secret" },
      body: { idSize: 36, schema: [] },
    })

    expect(command).toContain("-X PUT")
    expect(command).toContain('-H "Authorization: Bearer $ASPECTED_TOKEN"')
    expect(command).toContain("-H 'Content-Type: application/json'")
    expect(command).toContain('"idSize": 36')
  })

  it("never renders the real token", () => {
    const token = `tok-${crypto.randomUUID()}`
    const command = buildCurlCommand({
      method: "GET",
      url: "http://localhost:8080/indexes",
      headers: { authorization: `Bearer ${token}` },
    })

    expect(command).not.toContain(token)
    expect(command).toBe(
      `curl 'http://localhost:8080/indexes' -H "authorization: Bearer $${CURL_TOKEN_ENV}"`,
    )
  })

  it("masks a bare credential with no scheme", () => {
    const command = buildCurlCommand({
      method: "GET",
      url: "http://localhost:8080/indexes",
      headers: { Authorization: "rawvalue" },
    })

    expect(command).not.toContain("rawvalue")
    expect(command).toContain('-H "Authorization: $ASPECTED_TOKEN"')
  })

  it("keeps the variable unquoted by single quotes so the shell expands it", () => {
    const command = buildCurlCommand({
      method: "GET",
      url: "http://localhost:8080/indexes",
      headers: { Authorization: "Bearer x'; rm -rf / #" },
    })

    expect(command).not.toContain("rm -rf")
    expect(command).not.toContain("'Authorization")
  })
})
