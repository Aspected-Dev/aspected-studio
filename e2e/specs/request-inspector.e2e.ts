import { expect, test } from "../support/test.ts"

test.use({ permissions: ["clipboard-read", "clipboard-write"] })

test("Code sheet and copied curl use $ASPECTED_TOKEN, never the token", async ({ page, connect, token }) => {
  await connect({ path: "/indexes/products/search" })

  await page.getByRole("button", { name: "Search" }).first().click()
  await expect(page.getByRole("cell", { name: "p-001" })).toBeVisible()

  await page.getByRole("button", { name: "Code" }).click()
  const sheet = page.getByRole("dialog")
  await expect(sheet).toContainText("Bearer $ASPECTED_TOKEN")

  await sheet.getByRole("button", { name: "Copy" }).click()
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  expect(copied).toContain("Bearer $ASPECTED_TOKEN")
  expect(copied.includes(token)).toBe(false)
})
