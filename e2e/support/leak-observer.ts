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
  /** Canary prefix to look for. */
  prefix: string
  /** Name of the exposed binding that receives findings. */
  binding: string
}

/**
 * Watches the document for the canary prefix and reports where it appears.
 *
 * Checks text nodes, attributes (except a password input's `value`),
 * non-password input and textarea values, and text written to the clipboard.
 * Each finding is a short element path such as `div.toast > span (text)`.
 * Findings never include the matched value.
 *
 * Also defines `window.__e2eLeakScan()` for a full rescan on demand, and
 * queues findings in `window.__e2eLeakQueue` until the binding is available.
 */
export function installLeakObserver({ prefix, binding }: LeakObserverArgs) {
  type LeakWindow = Window & {
    __e2eLeakQueue?: string[]
    __e2eLeakScan?: () => string[]
    [key: string]: unknown
  }
  const w = window as unknown as LeakWindow
  w.__e2eLeakQueue = w.__e2eLeakQueue ?? []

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
        if (current.id && !current.id.includes(prefix)) {
          part += `#${current.id}`
        }
        const testId = current.getAttribute("data-testid") ??
          current.getAttribute("data-slot")
        if (testId && !testId.includes(prefix)) part += `[${testId}]`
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
      if (attribute.value.includes(prefix)) {
        found.push(`${describe(element)} [attribute ${attribute.name}]`)
      }
    }
    if (
      (element instanceof HTMLInputElement && !isPassword(element)) ||
      element instanceof HTMLTextAreaElement
    ) {
      if (element.value.includes(prefix)) {
        found.push(`${describe(element)} (input value)`)
      }
    }
  }

  const scanTree = (root: Node, found: string[]) => {
    if (root.nodeType === Node.TEXT_NODE) {
      if ((root as Text).data.includes(prefix)) {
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
        if ((node as Text).data.includes(prefix)) {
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
      if (text.includes(prefix)) report("clipboard.writeText")
      return writeText(text)
    }
  }

  w.__e2eLeakScan = () => {
    const found: string[] = []
    if (document.documentElement) scanTree(document.documentElement, found)
    return found
  }
}
