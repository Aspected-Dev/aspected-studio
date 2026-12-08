import { expect, test } from "../support/test.ts"

test("opens connected to the fake server and lists its indexes", async ({ page, connect, aspected }) => {
  await connect()

  await expect(page.getByRole("heading", { name: "Indexes" })).toBeVisible()
  await expect(page.getByText("products", { exact: true })).toBeVisible()
  await expect(page.getByText("archive", { exact: true })).toBeVisible()

  expect(aspected.requests.length).toBeGreaterThan(0)
  expect(aspected.requests.every((request) => request.authorized)).toBe(true)
})
