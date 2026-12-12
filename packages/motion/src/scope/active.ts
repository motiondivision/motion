import { getActiveScope } from "./current"
import type { ScopeWork } from "./types"

const work = () => getActiveScope() as ScopeWork | undefined

/**
 * The root element of the active `scopeMotion` scope: selectors resolve
 * inside it.
 */
export const getScopeRoot = () => work()?.root

/**
 * Records the inline style of each element the first time work in the
 * active scope resolves it, so `cancel()` can restore it.
 */
export const trackScopeElements = (elements: Element[]) => {
    const tracked = work()?.elements_
    if (tracked) {
        for (const element of elements) {
            !element ||
                tracked.has(element) ||
                tracked.set(element, element.getAttribute("style"))
        }
    }
}
