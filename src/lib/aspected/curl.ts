/** Inputs used to render an equivalent curl command. */
export type CurlRequest = {
  method: string
  url: string
  headers?: Record<string, string>
  body?: unknown
}

/**
 * Shell variable that stands in for the API token in generated curl.
 *
 * The same name is read by the `utility/` seed and verify scripts, so a user
 * who runs `export ASPECTED_TOKEN=...` once can paste any generated command.
 */
export const CURL_TOKEN_ENV = "ASPECTED_TOKEN"

/**
 * Builds a copyable curl command for a JSON HTTP request.
 *
 * An `Authorization` header never appears with its real value. It renders as
 * `-H "Authorization: Bearer $ASPECTED_TOKEN"` so the token cannot leak through
 * the screen, a screenshot, or the clipboard, and the copied command still
 * works once the variable is exported.
 */
export function buildCurlCommand(request: CurlRequest): string {
  const parts = ["curl"]

  if (request.method.toUpperCase() !== "GET") {
    parts.push("-X", request.method.toUpperCase())
  }

  parts.push(shellQuote(request.url))

  const headers = request.headers ?? {}
  for (const [name, value] of Object.entries(headers)) {
    if (name.toLowerCase() === "authorization") {
      parts.push("-H", tokenHeader(name, value))
      continue
    }
    parts.push("-H", shellQuote(`${name}: ${value}`))
  }

  if (request.body !== undefined) {
    if (
      !Object.keys(headers).some((name) =>
        name.toLowerCase() === "content-type"
      )
    ) {
      parts.push("-H", shellQuote("Content-Type: application/json"))
    }
    parts.push("-d", shellQuote(JSON.stringify(request.body, null, 2)))
  }

  return parts.join(" ")
}

/**
 * Renders an auth header with the credential swapped for the token variable.
 * Double quotes let the shell expand the variable. Only the auth scheme from
 * the original value is kept, and only when it is a plain word.
 */
function tokenHeader(name: string, value: string): string {
  const scheme = /^([A-Za-z]+)\s/.exec(value)?.[1]
  const credential = scheme
    ? `${scheme} $${CURL_TOKEN_ENV}`
    : `$${CURL_TOKEN_ENV}`
  const safeName = /^[A-Za-z0-9-]+$/.test(name) ? name : "Authorization"
  return `"${safeName}: ${credential}"`
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`
}
