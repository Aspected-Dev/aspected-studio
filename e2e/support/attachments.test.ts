import { mkdtemp, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { attachmentLeaks } from "./attachments.ts"

describe("attachmentLeaks", () => {
  it("finds the needle in bodies and text files, but not binary files", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "attachments-"))
    try {
      const textFile = path.join(dir, "log.txt")
      const imageFile = path.join(dir, "shot.png")
      await writeFile(textFile, "prefix e2e-canary-token-1 suffix")
      await writeFile(imageFile, "e2e-canary-token-1")

      const leaks = attachmentLeaks([
        {
          name: "body",
          contentType: "text/plain",
          body: new TextEncoder().encode("e2e-canary-token-1"),
        },
        { name: "clean", contentType: "text/plain", body: new Uint8Array() },
        { name: "log", contentType: "text/plain", path: textFile },
        { name: "shot", contentType: "image/png", path: imageFile },
      ], ["e2e-canary-"])

      expect(leaks).toEqual(['attachment "body"', 'attachment "log"'])

      const uuid = "0f1e2d3c-4b5a-4968-8776-655443322110"
      expect(attachmentLeaks([{
        name: "stripped",
        contentType: "text/plain",
        body: new TextEncoder().encode(`id ${uuid}`),
      }], ["e2e-canary-", uuid])).toEqual(['attachment "stripped"'])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
