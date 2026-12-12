import { getActiveScope } from "../scope/current"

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
    const active: any = getActiveScope()
    let elements: Element[] = []
    if (elementOrSelector == null) return elements
    if (typeof elementOrSelector === "string") {
        if (typeof document === "undefined") return elements
        const root: any =
            (scope as any)?.current ?? scope ?? active?.root ?? document
        let found = selectorCache?.[elementOrSelector]
        if (!found) {
            found = root ? root.querySelectorAll(elementOrSelector) : []
            if (selectorCache) selectorCache[elementOrSelector] = found!
        }
        elements = Array.from(found!)
    } else {
        elements =
            "length" in (elementOrSelector as any)
                ? Array.from(elementOrSelector as ArrayLike<Element>)
                : [elementOrSelector as Element]
    }
    active?.track_?.(elements)
    return elements
}
