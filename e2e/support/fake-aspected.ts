/**
 * In-memory fake of the Aspected REST API for e2e tests.
 *
 * The fake is plain request-in, response-out logic with no Playwright
 * dependency, so Vitest can test it directly. `e2e/support/test.ts` wires it to
 * the browser through route interception on {@link FAKE_ASPECTED_ORIGIN}.
 *
 * Every request body and every response is checked against the app's own Zod
 * schemas, so the fake cannot drift from what Studio expects. A mismatch, an
 * unknown route, or an invalid request body is recorded in
 * {@link FakeAspected.problems} and fails the test. Missing indexes and
 * documents are ordinary 404s, as on the real server.
 *
 * @module
 */

import type { z } from "zod"
import {
  type Aspect,
  type CreateIndexRequest,
  createIndexRequestSchema,
  createIndexResponseSchema,
  deleteIndexResponseSchema,
  type DocEntry,
  getDocResponseSchema,
  getIndexResponseSchema,
  type IndexDetail,
  listDocsResponseSchema,
  listIndexesResponseSchema,
  searchIndexRequestSchema,
  searchIndexResponseSchema,
  statusResponseSchema,
  uploadDocsRequestSchema,
  uploadDocsResponseSchema,
} from "../../src/lib/aspected/types.ts"

/**
 * Origin the fake answers on. It never resolves on a real network, so a test
 * can never reach a developer's own Aspected server by accident.
 */
export const FAKE_ASPECTED_ORIGIN = "http://aspected.test"

/** An HTTP request as seen by the fake. Header names are lowercase. */
export type FakeRequest = {
  method: string
  url: string
  headers: Record<string, string>
  body?: string | null
}

/** The fake's answer, ready for `route.fulfill`. */
export type FakeResponse = {
  status: number
  headers: Record<string, string>
  body: string
}

/** What a test can assert about a request. Holds no header values. */
export type RecordedFakeRequest = {
  method: string
  path: string
  /** Whether the request carried the expected `Authorization` header. */
  authorized: boolean
}

/** An index to preload: its create request plus its documents. */
export type FakeIndexSeed = {
  request: CreateIndexRequest
  docs?: DocEntry[]
}

/** Initial state for {@link FakeAspected}. */
export type FakeAspectedSeed = {
  /**
   * When set, every request must send `Authorization: Bearer <token>`, as a
   * server with a static API token would. Use a canary, never a real token.
   */
  token?: string
  /** Indexes to preload, keyed by name. */
  indexes?: Record<string, FakeIndexSeed>
}

type StoredIndex = { detail: IndexDetail; docs: Map<string, DocEntry> }

const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, PUT, POST, DELETE, OPTIONS",
  "access-control-allow-headers": "authorization, content-type",
}

const DEFAULT_HNSW: IndexDetail["hnsw"] = {
  M: 16,
  Mmax: 16,
  Mmax0: 32,
  mL: 0.36,
  efConstruction: 200,
  efSearch: 64,
  extendCandidates: false,
  keepPrunedConnections: true,
  maxStoreSize: 1_000_000,
}

/** An expected HTTP error, such as a missing index. Not a test failure. */
class FakeHttpError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/**
 * A request the real server would not understand either: an unknown route or
 * an invalid body. Answered with an HTTP error and recorded as a problem, so
 * the test fails even when the spec does not check the UI.
 */
class FakeContractError extends FakeHttpError {
  readonly problem: string

  constructor(status: number, problem: string, message: string) {
    super(status, message)
    this.problem = problem
  }
}

function noRoute(method: string, url: URL): FakeContractError {
  return new FakeContractError(
    404,
    "no route",
    `No route for ${method} ${url.pathname}`,
  )
}

/** In-memory Aspected server. One instance per test. */
export class FakeAspected {
  /** Token the fake requires, if any. */
  readonly token: string | undefined
  /** Requests received, in order. */
  readonly requests: RecordedFakeRequest[] = []
  /** Contract violations. The e2e fixture fails the test if any exist. */
  readonly problems: string[] = []
  private readonly indexes = new Map<string, StoredIndex>()

  constructor(seed: FakeAspectedSeed = {}) {
    this.token = seed.token
    for (const [name, index] of Object.entries(seed.indexes ?? {})) {
      this.addIndex(name, index)
    }
  }

  /** Adds or replaces an index. */
  addIndex(name: string, seed: FakeIndexSeed): void {
    const request = createIndexRequestSchema.parse(seed.request)
    const docs = new Map((seed.docs ?? []).map((doc) => [doc.id, doc]))
    this.indexes.set(name, { detail: toDetail(name, request), docs })
  }

  /** Names of the indexes the fake currently holds. */
  indexNames(): string[] {
    return [...this.indexes.keys()]
  }

  /**
   * Answers one request.
   *
   * @param request The intercepted request.
   * @returns The response to send back.
   */
  handle(request: FakeRequest): FakeResponse {
    const url = new URL(request.url)
    const method = request.method.toUpperCase()

    if (method === "OPTIONS") {
      return { status: 204, headers: { ...CORS_HEADERS }, body: "" }
    }

    const authorized = this.token === undefined ||
      request.headers.authorization === `Bearer ${this.token}`
    this.requests.push({ method, path: url.pathname, authorized })

    if (!authorized) {
      return json(401, { error: "Missing or invalid API token" })
    }

    try {
      return this.route(method, url, request.body ?? null)
    } catch (caught) {
      if (caught instanceof FakeContractError) {
        this.problems.push(`${method} ${url.pathname}: ${caught.problem}`)
      }
      if (caught instanceof FakeHttpError) {
        return json(caught.status, { error: caught.message })
      }
      const message = caught instanceof Error ? caught.message : String(caught)
      this.problems.push(`${method} ${url.pathname}: ${message}`)
      return json(500, { error: "Fake Aspected contract violation" })
    }
  }

  private route(method: string, url: URL, body: string | null): FakeResponse {
    const parts = url.pathname.split("/").filter(Boolean).map(
      decodeURIComponent,
    )
    const [root, name, sub, id] = parts

    if (method === "GET" && parts.length === 1 && root === "status") {
      return ok(statusResponseSchema, {
        version: "0.0.0-e2e",
        uptime: "1m",
        config: {
          corsEnabled: true,
          httpsEnabled: false,
          tokenAuthEnabled: this.token !== undefined,
        },
      })
    }

    if (root !== "indexes") {
      throw noRoute(method, url)
    }

    if (parts.length === 1 && method === "GET") {
      const { page, limit } = paging(url, 100)
      const names = this.indexNames().sort()
      return ok(listIndexesResponseSchema, {
        total: names.length,
        page,
        limit,
        data: names.slice((page - 1) * limit, page * limit).map((n) => ({
          name: n,
        })),
      })
    }

    if (parts.length === 2) {
      if (method === "PUT") {
        const request = parseBody(createIndexRequestSchema, body)
        const created = !this.indexes.has(name)
        if (created) this.addIndex(name, { request })
        return ok(createIndexResponseSchema, { data: { created } })
      }
      if (method === "GET") {
        return ok(getIndexResponseSchema, { data: this.index(name).detail })
      }
      if (method === "DELETE") {
        const deleted = this.indexes.delete(name)
        return ok(deleteIndexResponseSchema, { data: { deleted } })
      }
    }

    if (sub === "search" && parts.length === 3 && method === "POST") {
      const request = parseBody(searchIndexRequestSchema, body)
      const docs = [...this.index(name).docs.values()]
        .sort((a, b) => a.id.localeCompare(b.id))
        .slice(0, request.k)
      return ok(searchIndexResponseSchema, {
        data: docs.map((doc, rank) => ({
          id: doc.id,
          distance: Number((rank * 0.1).toFixed(2)),
          ...(request.withDocs ? { doc: doc.doc } : {}),
        })),
      })
    }

    if (sub === "docs" && parts.length === 3 && method === "GET") {
      const { page, limit } = paging(url, 10)
      const ids = url.searchParams.get("ids")?.split(",").filter(Boolean)
      const all = [...this.index(name).docs.values()]
        .filter((doc) => !ids || ids.includes(doc.id))
        .sort((a, b) => a.id.localeCompare(b.id))
      return ok(listDocsResponseSchema, {
        total: all.length,
        page,
        limit,
        data: all.slice((page - 1) * limit, page * limit),
      })
    }

    if (sub === "docs" && parts.length === 3 && method === "POST") {
      const request = parseBody(uploadDocsRequestSchema, body)
      const docs = this.index(name).docs
      const result = { created: [], updated: [], deleted: [] } as {
        created: string[]
        updated: string[]
        deleted: string[]
      }
      for (const row of request.data) {
        if (row.doc === undefined) {
          if (docs.delete(row.id)) result.deleted.push(row.id)
          continue
        }
        ;(docs.has(row.id) ? result.updated : result.created).push(row.id)
        docs.set(row.id, { id: row.id, doc: row.doc })
      }
      return ok(uploadDocsResponseSchema, { data: result })
    }

    if (sub === "docs" && parts.length === 4 && method === "GET") {
      const doc = this.index(name).docs.get(id)
      if (!doc) throw new FakeHttpError(404, `Document ${id} not found`)
      return ok(getDocResponseSchema, { data: doc })
    }

    throw noRoute(method, url)
  }

  private index(name: string): StoredIndex {
    const index = this.indexes.get(name)
    if (!index) throw new FakeHttpError(404, `Index ${name} not found`)
    return index
  }
}

function json(status: number, payload: unknown): FakeResponse {
  return {
    status,
    headers: { ...CORS_HEADERS, "content-type": "application/json" },
    body: JSON.stringify({ ...(payload as object), time: 1 }),
  }
}

function ok<T>(schema: z.ZodType<T>, payload: unknown): FakeResponse {
  const enveloped = { ...(payload as object), status: "success", time: 1 }
  return json(200, schema.parse(enveloped))
}

function parseBody<T>(schema: z.ZodType<T>, body: string | null): T {
  const parsed = schema.safeParse(body ? JSON.parse(body) : undefined)
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "(body)"}: ${issue.message}`)
      .join("; ")
    throw new FakeContractError(
      400,
      `invalid request body (${issues})`,
      `Invalid request body: ${issues}`,
    )
  }
  return parsed.data
}

function paging(url: URL, defaultLimit: number) {
  const page = Number(url.searchParams.get("page") ?? 1) || 1
  const limit = Number(url.searchParams.get("limit") ?? defaultLimit) ||
    defaultLimit
  return { page, limit }
}

function toDetail(name: string, request: CreateIndexRequest): IndexDetail {
  return {
    name,
    idSize: request.idSize,
    numDims: request.schema.reduce((sum, aspect) => sum + dims(aspect), 0),
    distanceType: request.distanceType ?? "Cosine",
    schema: request.schema.map((aspect) => ({
      name: aspect.name,
      type: aspect.type,
      path: aspect.path,
      settings: aspect.settings as Record<string, unknown>,
      ...(aspect.multiplier === undefined
        ? {}
        : { multiplier: aspect.multiplier }),
    })),
    hnsw: { ...DEFAULT_HNSW, ...request.hnsw },
  }
}

function dims(aspect: Aspect): number {
  switch (aspect.type) {
    case "enum":
      return aspect.settings.values.length
    case "text":
      return 384
    case "number":
      return 1
    case "datetime":
      return 2
    case "raw":
      return aspect.settings.numDims
    case "dict":
      return Object.keys(aspect.settings.values).length
  }
}
