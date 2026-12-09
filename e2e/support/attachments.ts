/**
 * Attachment checks for the leak guard. Kept free of Playwright imports so
 * Vitest can test it directly.
 *
 * @module
 */

import { readFileSync } from "node:fs"

/** The parts of a Playwright test attachment the guard reads. */
export type AttachmentLike = {
  name: string
  contentType: string
  path?: string
  body?: Uint8Array
}

/**
 * Lists attachments whose text contains any of `needles`. Binary attachments
 * stored as files, such as screenshots, are skipped: their text cannot be
 * read.
 *
 * @param attachments Attachments of the current test.
 * @param needles Strings to look for, e.g. from `canaryNeedles()`.
 * @returns One `attachment "<name>"` entry per match. Never the text itself.
 */
export function attachmentLeaks(
  attachments: readonly AttachmentLike[],
  needles: readonly string[],
): string[] {
  const leaks: string[] = []
  for (const attachment of attachments) {
    let text: string | undefined
    if (attachment.body) {
      text = new TextDecoder().decode(attachment.body)
    } else if (attachment.path && isTextual(attachment.contentType)) {
      text = readFileSync(attachment.path, "utf8")
    }
    if (text !== undefined && needles.some((needle) => text.includes(needle))) {
      leaks.push(`attachment "${attachment.name}"`)
    }
  }
  return leaks
}

function isTextual(contentType: string): boolean {
  return contentType.startsWith("text/") || contentType.includes("json") ||
    contentType.includes("xml")
}
