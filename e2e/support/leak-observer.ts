/**
 * In-page half of the leak guard.
 *
 * Playwright serialises {@link installLeakObserver} into an init script, so it
 * must stay self-contained: no imports and no references to outer scope.
 *
 * @module
 */

/** Arguments passed from the test process into the page. */
export type LeakObserverArgs = {
  /** Strings to look for: the canary prefix and the token's bare UUID. */
  needles: string[]
  /** Name of the exposed binding that receives findings. */
  binding: string
}

/**
 * Watches the page for the canary and reports where it appears.
 *
 * Checks text nodes, attributes (except a password input's `value`),
 * non-password input and textarea values, text written to the clipboard
 * (`writeText` and `write`), and console arguments. Console arguments are
 * serialised in full, because Playwright's own console text only shows nested
 * objects as `Object` or `Array(n)`.
 * Each finding is a short element path such as `div.toast > span (text)`.
 * Findings never include the matched value.
 *
 * Also defines `window.__e2eLeakScan()` for a full rescan on demand, and
 * queues findings in `window.__e2eLeakQueue` until the binding is available.
 */
export function installLeakObserver({ needles, binding }: LeakObserverArgs) {
  type LeakWindow = Window & {
    __e2eLeakQueue?: string[]
    __e2eLeakScan?: () => string[]
    [key: string]: unknown
  }
  const w = window as unknown as LeakWindow
  w.__e2eLeakQueue = w.__e2eLeakQueue ?? []

  const hit = (text: string) => needles.some((needle) => text.includes(needle))

  const report = (where: string) => {
    const send = w[binding]
    if (typeof send === "function") {
      void (send as (where: string) => Promise<void>)(where)
    } else {
      w.__e2eLeakQueue!.push(where)
    }
  }

  const describe = (node: Node | null): string => {
    const parts: string[] = []
    let current: Node | null = node
    while (current && parts.length < 4) {
      if (current instanceof Element) {
        let part = current.tagName.toLowerCase()
        if (current.id && !hit(current.id)) {
          part += `#${current.id}`
        }
        const testId = current.getAttribute("data-testid") ??
          current.getAttribute("data-slot")
        if (testId && !hit(testId)) part += `[${testId}]`
        parts.unshift(part)
      }
      current = current.parentNode
    }
    return parts.join(" > ") || "document"
  }

  const isPassword = (element: Element) =>
    element instanceof HTMLInputElement && element.type === "password"

  const checkElement = (element: Element, found: string[]) => {
    for (const attribute of Array.from(element.attributes)) {
      if (attribute.name === "value" && isPassword(element)) continue
      if (hit(attribute.value)) {
        found.push(`${describe(element)} [attribute ${attribute.name}]`)
      }
    }
    if (
      (element instanceof HTMLInputElement && !isPassword(element)) ||
      element instanceof HTMLTextAreaElement
    ) {
      if (hit(element.value)) {
        found.push(`${describe(element)} (input value)`)
      }
    }
  }

  const scanTree = (root: Node, found: string[]) => {
    if (root.nodeType === Node.TEXT_NODE) {
      if (hit((root as Text).data)) {
        found.push(`${describe(root.parentNode)} (text)`)
      }
      return
    }
    if (root instanceof Element) checkElement(root, found)
    const walker = document.createTreeWalker(
      root,
      NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
    )
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeType === Node.TEXT_NODE) {
        if (hit((node as Text).data)) {
          found.push(`${describe(node.parentNode)} (text)`)
        }
      } else {
        checkElement(node as Element, found)
      }
    }
  }

  const flush = (found: string[]) => {
    for (const where of found) report(where)
  }

  new MutationObserver((mutations) => {
    const found: string[] = []
    for (const mutation of mutations) {
      if (mutation.type === "characterData") {
        scanTree(mutation.target, found)
      } else if (mutation.type === "attributes") {
        if (mutation.target instanceof Element) {
          checkElement(mutation.target, found)
        }
      } else {
        mutation.addedNodes.forEach((node) => scanTree(node, found))
      }
    }
    flush(found)
  }).observe(document, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
  })

  document.addEventListener("input", (event) => {
    const found: string[] = []
    if (event.target instanceof Element) checkElement(event.target, found)
    flush(found)
  }, true)

  const clipboard = navigator.clipboard
  if (clipboard?.writeText) {
    const writeText = clipboard.writeText.bind(clipboard)
    clipboard.writeText = (text: string) => {
      if (hit(text)) report("clipboard.writeText")
      return writeText(text)
    }
  }
  if (clipboard?.write) {
    const write = clipboard.write.bind(clipboard)
    clipboard.write = async (items: ClipboardItems) => {
      for (const item of items) {
        for (const type of item.types) {
          try {
            if (hit(await (await item.getType(type)).text())) {
              report("clipboard.write")
            }
          } catch {
            // Unreadable item: nothing to check.
          }
        }
      }
      return write(items)
    }
  }

  // Serialise console arguments in full: nested objects, arrays, Maps, Sets
  // and Errors (message and stack), skipping cycles.
  const deepText = (value: unknown): string => {
    if (typeof value === "string") return value
    if (value instanceof Error) return `${value.message}\n${value.stack ?? ""}`
    const seen = new WeakSet<object>()
    try {
      return JSON.stringify(value, (_key, item: unknown) => {
        if (item instanceof Error) {
          return { message: item.message, stack: item.stack }
        }
        if (item instanceof Map) return Object.fromEntries(item)
        if (item instanceof Set) return [...item]
        if (typeof item === "bigint") return String(item)
        if (typeof item === "object" && item !== null) {
          if (seen.has(item)) return undefined
          seen.add(item)
        }
        return item
      }) ?? String(value)
    } catch {
      try {
        return String(value)
      } catch {
        return ""
      }
    }
  }

  const consoleMethods = [
    "log",
    "info",
    "warn",
    "error",
    "debug",
    "trace",
    "dir",
    "table",
  ] as const
  for (const method of consoleMethods) {
    const original = console[method] as (...args: unknown[]) => void
    if (typeof original !== "function") continue
    console[method] = function (this: Console, ...args: unknown[]) {
      if (args.some((arg) => hit(deepText(arg)))) report(`console.${method}`)
      return original.apply(this, args)
    } as typeof console.log
  }

  w.__e2eLeakScan = () => {
    const found: string[] = []
    if (document.documentElement) scanTree(document.documentElement, found)
    return found
  }
}
