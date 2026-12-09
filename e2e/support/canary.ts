/**
 * Canary tokens: random, obviously fake credentials used in every e2e test.
 *
 * Tests never handle a real API token. Each test gets a fresh canary instead,
 * and the leak guard fails the test if the UI ever shows it. That way a change
 * that would expose a real token is caught on every PR, with nothing real at
 * stake.
 *
 * @module
 */

/** Prefix shared by every canary, so scanners can recognise and allow them. */
export const CANARY_PREFIX = "e2e-canary-"

/**
 * Creates a fresh canary value.
 *
 * @param label Short word describing what the canary stands in for.
 * @returns A unique value such as `e2e-canary-token-1b4e...`.
 */
export function newCanary(label = "token"): string {
  return `${CANARY_PREFIX}${label}-${crypto.randomUUID()}`
}

/** True when `value` is a canary created by {@link newCanary}. */
export function isCanary(value: string): boolean {
  return value.startsWith(CANARY_PREFIX)
}

/** Length of the UUID that ends every canary. */
const UUID_LENGTH = 36

/**
 * What the leak guard searches for: the canary prefix, and the token's bare
 * UUID, so a leak with the prefix stripped (or reformatted) is still caught.
 *
 * @param token This test's canary token.
 * @returns Strings that must never show up in the UI or test output.
 */
export function canaryNeedles(token: string): string[] {
  return isCanary(token)
    ? [CANARY_PREFIX, token.slice(-UUID_LENGTH)]
    : [CANARY_PREFIX]
}
