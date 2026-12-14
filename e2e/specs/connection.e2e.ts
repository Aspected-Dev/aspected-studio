import { expect, FAKE_ASPECTED_ORIGIN, test } from "../support/test.ts"

test.describe("connection dialog", () => {
  test("connects with the API token without ever showing it", async ({ page, aspected, token }) => {
    await page.goto("/")
    await page.getByRole("button", { name: "Add new connection" }).click()

    const dialog = page.getByRole("dialog")
    await dialog.getByLabel("Server URL", { exact: true }).fill(
      FAKE_ASPECTED_ORIGIN,
    )
    await dialog.getByLabel("API token", { exact: true }).fill(token)
    await dialog.getByRole("button", { name: "Save and Connect" }).click()

    await expect(page.getByRole("heading", { name: "Indexes" })).toBeVisible()
    await expect(page.getByText("products", { exact: true })).toBeVisible()
    expect(aspected.requests.length).toBeGreaterThan(0)
    expect(aspected.requests.every((request) => request.authorized)).toBe(true)
  })

  test("asks for the token when the server rejects it", async ({ page, aspected, token }) => {
    await page.goto("/")
    await page.getByRole("button", { name: "Add new connection" }).click()

    const dialog = page.getByRole("dialog")
    await dialog.getByLabel("Server URL", { exact: true }).fill(
      FAKE_ASPECTED_ORIGIN,
    )
    await dialog.getByLabel("API token", { exact: true }).fill(`${token}-stale`)
    await dialog.getByRole("button", { name: "Connect", exact: true }).click()

    await expect(
      dialog.getByText("This server requires an API token."),
    ).toBeVisible()
    expect(aspected.requests.some((request) => !request.authorized)).toBe(true)
  })
})
