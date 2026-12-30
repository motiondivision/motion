import { frameData } from "motion-dom"

const threshold = 50
// Pixels per millisecond (25px per frame at 60fps)
const maxSpeed = 1.5

const scrollingOverflow = /^(?:auto|scroll)$/u

interface ScrollState {
    /**
     * -1 for "start" (top/left), 1 for "end" (bottom/right).
     */
    edge: number
    limit: number
}

/**
 * Per axis and scrollable element, for the current drag: the edge it's
 * auto-scrolling towards, and its scroll limit when that began, which stops
 * the item growing the content as it's dragged. A drag in a Reorder.Board
 * scrolls on both axes, often of one element (like the page), and can
 * scroll several, so they're kept per axis and all cleared when it ends.
 */
const scrollStates = {
    x: new Map<HTMLElement, ScrollState>(),
    y: new Map<HTMLElement, ScrollState>(),
}

export function resetAutoScrollState(): void {
    scrollStates.x.clear()
    scrollStates.y.clear()
}

const isDocumentScroll = (element: Element) =>
    element === document.body || element === document.documentElement

export function autoScrollIfNeeded(
    groupElement: Element | null,
    pointerPosition: number,
    axis: "x" | "y",
    velocity: number
): void {
    const isX = axis === "x"
    const start = isX ? "left" : "top"
    const scrollSize = isX ? "scrollWidth" : "scrollHeight"
    const clientSize = isX ? "clientWidth" : "clientHeight"

    /**
     * An element that scrolls on one axis computes overflow auto on both
     * (e.g. a column of a board that scrolls the other way), so it must also
     * have content to scroll on this one.
     */
    const canScroll = (element: Element) =>
        isDocumentScroll(element) ||
        (scrollingOverflow.test(
            getComputedStyle(element)[isX ? "overflowX" : "overflowY"]
        ) &&
            element[scrollSize] > element[clientSize])

    let element = groupElement?.parentElement
    while (element && !canScroll(element)) element = element.parentElement
    if (!element) return

    const isDocument = isDocumentScroll(element)
    const windowSize = window[isX ? "innerWidth" : "innerHeight"]
    const windowScroll = window[isX ? "scrollX" : "scrollY"]
    const scrollOffset = isX ? "scrollLeft" : "scrollTop"
    const rect = element.getBoundingClientRect()

    /**
     * The gesture system uses pageX/pageY but getBoundingClientRect()
     * returns viewport-relative coordinates, so account for page scroll.
     */
    const pointer = pointerPosition - windowScroll
    const distanceFromStart = pointer - Math.max(0, rect[start])
    const distanceFromEnd =
        Math.min(windowSize, rect[isX ? "right" : "bottom"]) - pointer

    const states = scrollStates[axis]
    const edge =
        distanceFromStart < threshold ? -1 : distanceFromEnd < threshold ? 1 : 0

    // If not in any threshold zone, clear this axis' state
    if (!edge) {
        states.delete(element)
        return
    }

    let state = states.get(element)

    if (state?.edge !== edge) {
        // Only start scrolling if velocity is towards the edge
        if (!(velocity * edge > 0)) return

        state = {
            edge,
            limit:
                element[scrollSize] -
                (isDocument ? windowSize : element[clientSize]),
        }
        states.set(element, state)
    }

    if (
        edge > 0 &&
        (isDocument ? windowScroll : element[scrollOffset]) >= state.limit
    ) {
        return
    }

    /**
     * Speed ramps up towards the edge and is capped at maxSpeed once the
     * pointer reaches or passes it. This runs from onDrag, within a frame, so
     * scale by the frame's elapsed time to scroll at the same speed whatever
     * the display's refresh rate.
     */
    const intensity = Math.min(
        1,
        1 - (edge < 0 ? distanceFromStart : distanceFromEnd) / threshold
    )
    const amount = edge * maxSpeed * intensity * intensity * frameData.delta

    isDocument
        ? window.scrollBy({ [start]: amount })
        : (element[scrollOffset] += amount)
}
