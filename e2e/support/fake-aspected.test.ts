import { describe, expect, it } from "vitest"
import { allFixtures, catalogSeed } from "../fixtures/catalog.ts"
import {
  getDocResponseSchema,
  listIndexesResponseSchema,
  searchIndexResponseSchema,
  statusResponseSchema,
} from "../../src/lib/aspected/types.ts"
import { newCanary } from "./canary.ts"
import {
  FAKE_ASPECTED_ORIGIN,
  FakeAspected,
  type FakeRequest,
} from "./fake-aspected.ts"
import { collectEnvSecrets, scanText } from "./leak-scan.ts"

const get = (path: string, headers: Record<string, string> = {}) => ({
  method: "GET",
  url: `${FAKE_ASPECTED_ORIGIN}${path}`,
  headers,
})

const send = (
  method: string,
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
): FakeRequest => ({
  method,
  url: `${FAKE_ASPECTED_ORIGIN}${path}`,
  headers,
  body: JSON.stringify(body),
})

const bodyOf = (response: { body: string }) => JSON.parse(response.body)

describe("FakeAspected", () => {
  it("serves status and the seeded index list in the app's schemas", () => {
    const fake = new FakeAspected(catalogSeed)

    const status = fake.handle(get("/status"))
    expect(status.status).toBe(200)
    expect(statusResponseSchema.parse(bodyOf(status)).config.tokenAuthEnabled)
      .toBe(false)

    const list = listIndexesResponseSchema.parse(
      bodyOf(fake.handle(get("/indexes?page=1&limit=100"))),
    )
    expect(list.data.map((row) => row.name)).toEqual(["archive", "products"])
    expect(fake.problems).toEqual([])
  })

  it("requires the token when one is set and records only a flag", () => {
    const token = newCanary()
    const fake = new FakeAspected({ ...catalogSeed, token })

    expect(fake.handle(get("/status")).status).toBe(401)
    expect(
      fake.handle(get("/status", { authorization: "Bearer wrong" })).status,
    )
      .toBe(401)
    expect(
      fake.handle(get("/status", { authorization: `Bearer ${token}` })).status,
    ).toBe(200)

    expect(fake.requests.map((request) => request.authorized)).toEqual([
      false,
      false,
      true,
    ])
    expect(JSON.stringify(fake.requests)).not.toContain(token)
  })

  it("answers CORS preflight without checking auth", () => {
    const fake = new FakeAspected({ token: newCanary() })
    const response = fake.handle({ ...get("/indexes"), method: "OPTIONS" })

    expect(response.status).toBe(204)
    expect(response.headers["access-control-allow-headers"]).toContain(
      "authorization",
    )
    expect(fake.requests).toEqual([])
  })

  it("searches, uploads, reads and deletes documents", () => {
    const fake = new FakeAspected(catalogSeed)

    const search = searchIndexResponseSchema.parse(bodyOf(fake.handle(
      send("POST", "/indexes/products/search", {
        k: 2,
        query: { category: "books" },
        withDocs: true,
      }),
    )))
    expect(search.data.map((row) => row.id)).toEqual(["p-001", "p-002"])
    expect(search.data[0].doc).toMatchObject({ category: "books" })

    const upload = bodyOf(fake.handle(send("POST", "/indexes/products/docs", {
      data: [
        { id: "p-005", doc: { title: "New", category: "music", price: 5 } },
        { id: "p-001" },
      ],
    })))
    expect(upload.data).toEqual({
      created: ["p-005"],
      updated: [],
      deleted: ["p-001"],
    })

    const doc = getDocResponseSchema.parse(
      bodyOf(fake.handle(get("/indexes/products/docs/p-005"))),
    )
    expect(doc.data.doc).toMatchObject({ title: "New" })
    expect(fake.handle(get("/indexes/products/docs/p-001")).status).toBe(404)
  })

  it("answers an invalid request body with 400 and records a problem", () => {
    const fake = new FakeAspected(catalogSeed)
    const response = fake.handle(
      send("POST", "/indexes/products/search", { k: 0 }),
    )

    expect(response.status).toBe(400)
    expect(fake.problems).toHaveLength(1)
    expect(fake.problems[0]).toMatch(
      /^POST \/indexes\/products\/search: invalid request body/,
    )
  })

  it("answers an unknown route with 404 and records a problem", () => {
    const fake = new FakeAspected(catalogSeed)

    expect(fake.handle(get("/x")).status).toBe(404)
    expect(fake.handle(send("PATCH", "/indexes/products", {})).status).toBe(
      404,
    )
    expect(fake.problems).toEqual([
      "GET /x: no route",
      "PATCH /indexes/products: no route",
    ])
  })

  it("keeps not-found answers for missing indexes and documents silent", () => {
    const fake = new FakeAspected(catalogSeed)

    expect(fake.handle(get("/indexes/missing")).status).toBe(404)
    expect(fake.handle(get("/indexes/products/docs/missing")).status).toBe(404)
    expect(fake.problems).toEqual([])
  })

  it("creates an index and serves its detail", () => {
    const fake = new FakeAspected()
    const created = fake.handle(send("PUT", "/indexes/fresh", {
      idSize: 36,
      schema: [{
        name: "kind",
        path: "kind",
        type: "enum",
        settings: { values: ["a", "b"] },
      }],
    }))

    expect(bodyOf(created).data).toEqual({ created: true })
    expect(bodyOf(fake.handle(get("/indexes/fresh"))).data).toMatchObject({
      name: "fresh",
      numDims: 2,
    })
  })
})

describe("e2e fixtures", () => {
  it("contain nothing secret-shaped and no value from the environment", () => {
    const text = JSON.stringify(allFixtures)

    expect(
      scanText(text, "e2e/fixtures", {
        secrets: collectEnvSecrets(process.env),
      }),
    ).toEqual([])
  })

  it("load into the fake without contract problems", () => {
    expect(() => new FakeAspected(catalogSeed)).not.toThrow()
  })
})
