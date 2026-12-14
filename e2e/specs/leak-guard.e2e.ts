/**
 * Self-tests for the leak guard. They plant the canary token on purpose to
 * prove the guard notices, so a silently broken guard cannot go unnoticed.
 */
import { expect, test } from "../support/test.ts"

test.use({ permissions: ["clipboard-read", "clipboard-write"] })

test.describe("leak guard", () => {
  test("reports every place the canary appears, without its value", async ({ page, connect, token, leakGuard }) => {
    await connect()
    await expect(page.getByRole("heading", { name: "Indexes" })).toBeVisible()

    await page.evaluate(async (value) => {
      const text = document.createElement("p")
      text.dataset.testid = "planted-text"
      text.textContent = `leaked ${value}`
      const attribute = document.createElement("div")
      attribute.dataset.testid = "planted-attribute"
      attribute.title = value
      const input = document.createElement("input")
      input.dataset.testid = "planted-input"
      document.body.append(text, attribute, input)
      input.value = value
      console.log(`debug ${value}`)
      await navigator.clipboard.writeText(value)
    }, token)

    const findings = await leakGuard.findings()
    const report = findings.join("\n")
    expect(report).toContain("[planted-text] (text)")
    expect(report).toContain("[planted-attribute] [attribute title]")
    expect(report).toContain("[planted-input] (input value)")
    expect(report).toContain("console.log")
    expect(report).toContain("clipboard.writeText")
    expect(report.includes(token)).toBe(false)

    await page.evaluate(() => {
      for (const id of ["planted-text", "planted-attribute", "planted-input"]) {
        document.querySelector(`[data-testid="${id}"]`)?.remove()
      }
    })
    await leakGuard.clear()
    expect(await leakGuard.findings()).toEqual([])
  })

  test("watches popups opened during the test", async ({ page, connect, token, leakGuard }) => {
    await connect()
    const opened = page.waitForEvent("popup")
    await page.evaluate(() => {
      window.open("about:blank")
    })
    const popup = await opened

    await popup.evaluate((value) => {
      console.log(`debug ${value}`)
      alert(value)
    }, token)

    const report = (await leakGuard.findings()).join("\n")
    expect(report).toContain("console.log")
    expect(report).toContain("dialog message")
    expect(report.includes(token)).toBe(false)

    await popup.close()
    await leakGuard.clear()
    expect(await leakGuard.findings()).toEqual([])
  })

  test("checks console arguments deeply", async ({ page, connect, token, leakGuard }) => {
    await connect()
    await expect(page.getByRole("heading", { name: "Indexes" })).toBeVisible()

    await page.evaluate((value) => {
      // Nested values reach Playwright only as "Object" or "Array(1)".
      console.log([{ headers: { Authorization: "Bearer " + value } }])
      console.error("failed", {
        request: { headers: { authorization: value } },
      })
    }, token)

    const report = (await leakGuard.findings()).join("\n")
    expect(report).toContain("console.log")
    expect(report).toContain("console.error")
    expect(report.includes(token)).toBe(false)

    await leakGuard.clear()
  })

  test("reports the page URL, clipboard.write, and a stripped canary", async ({ page, connect, token, leakGuard }) => {
    await connect()
    await expect(page.getByRole("heading", { name: "Indexes" })).toBeVisible()
    const uuid = token.split("-").slice(-5).join("-")

    await page.goto(`/?ref=${token}`)
    await page.evaluate(async ({ value, uuid }) => {
      const item = new ClipboardItem({
        "text/plain": new Blob([value], { type: "text/plain" }),
      })
      await navigator.clipboard.write([item])
      const text = document.createElement("p")
      text.dataset.testid = "planted-uuid"
      text.textContent = `id ${uuid}`
      document.body.append(text)
    }, { value: token, uuid })

    const report = (await leakGuard.findings()).join("\n")
    expect(report).toContain("page URL")
    expect(report).toContain("clipboard.write")
    expect(report).toContain("[planted-uuid] (text)")
    expect(report.includes(token)).toBe(false)
    expect(report.includes(uuid)).toBe(false)

    await page.goto("/")
    await leakGuard.clear()
    expect(await leakGuard.findings()).toEqual([])
  })

  test("ignores the token inside a password field", async ({ page, connect, token, leakGuard }) => {
    await connect()
    await page.evaluate((value) => {
      const input = document.createElement("input")
      input.type = "password"
      input.setAttribute("value", value)
      document.body.append(input)
    }, token)

    expect(await leakGuard.findings()).toEqual([])
  })

  test("fails the test when a leak is left in place", async ({ page, connect, token }) => {
    test.fail(true, "The guard must fail a test that exposes the token.")
    await connect()
    await page.evaluate((value) => {
      const text = document.createElement("p")
      text.textContent = value
      document.body.append(text)
    }, token)
  })
})
