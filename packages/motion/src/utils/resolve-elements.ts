export type ElementOrSelector =
    | Element
    | Element[]
    | NodeListOf<Element>
    | ArrayLike<Element>
    | string

/**
 * Resolves an element, list of elements or CSS selector to an array.
 * `scope` limits selector matching to its descendants.
 */
export function resolveElements(
    elementOrSelector: ElementOrSelector | null | undefined,
    scope?: Element | Document | { current?: Element | null } | null,
    selectorCache?: Record<string, ArrayLike<Element>>
): Element[] {
    if (elementOrSelector == null) return []
    if (typeof elementOrSelector === "string") {
        if (typeof document === "undefined") return []
        const root: any = (scope as any)?.current ?? scope ?? document
        let found = selectorCache?.[elementOrSelector]
        if (!found) {
            found = root ? root.querySelectorAll(elementOrSelector) : []
            if (selectorCache) selectorCache[elementOrSelector] = found!
        }
        return Array.from(found!)
    }
    if ("length" in (elementOrSelector as any)) {
        return Array.from(elementOrSelector as ArrayLike<Element>)
    }
    return [elementOrSelector as Element]
}
