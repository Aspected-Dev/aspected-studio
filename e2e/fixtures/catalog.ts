/**
 * Synthetic product catalog for e2e tests.
 *
 * Fixtures are written by hand and never recorded from a real server, so they
 * cannot carry real tokens, licenses, or customer data. The fixture hygiene
 * test scans them for secrets anyway.
 *
 * @module
 */

import type {
  FakeAspectedSeed,
  FakeIndexSeed,
} from "../support/fake-aspected.ts"

/** A small index with an enum and a number aspect. */
export const productsIndex: FakeIndexSeed = {
  request: {
    idSize: 36,
    distanceType: "Cosine",
    schema: [
      {
        name: "category",
        path: "category",
        type: "enum",
        settings: { values: ["books", "games", "music"] },
      },
      {
        name: "price",
        path: "price",
        type: "number",
        settings: { min: 0, max: 100 },
      },
    ],
  },
  docs: [
    {
      id: "p-001",
      doc: { title: "Field Guide to Ferns", category: "books", price: 18 },
    },
    {
      id: "p-002",
      doc: { title: "Orbital Puzzle Box", category: "games", price: 34 },
    },
    {
      id: "p-003",
      doc: { title: "Lo-fi Harbour Sessions", category: "music", price: 12 },
    },
    {
      id: "p-004",
      doc: { title: "Night Garden Atlas", category: "books", price: 26 },
    },
  ],
}

/** A second, empty index so list views have more than one row. */
export const archiveIndex: FakeIndexSeed = {
  request: {
    idSize: 36,
    schema: [{
      name: "kind",
      path: "kind",
      type: "enum",
      settings: { values: ["old", "older"] },
    }],
  },
  docs: [],
}

/** Default seed: the two catalog indexes. */
export const catalogSeed: FakeAspectedSeed = {
  indexes: { products: productsIndex, archive: archiveIndex },
}

/** Every fixture, for the hygiene test. */
export const allFixtures = { productsIndex, archiveIndex, catalogSeed }
