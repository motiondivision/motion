import type { ScrollEdge, ScrollIntersection, ScrollOffset } from "./types"

export const defaultOffset: ScrollOffset = ["start start", "end end"]

const namedEdges: Record<string, number> = { start: 0, center: 0.5, end: 1 }

const isAbsolute = (edge: ScrollEdge) => /px|v[wh]$/.test(edge + "")

/**
 * An intersection as its target and container edges. A single edge is a
 * point on both, so a fraction (0.5, "50%", "center") is that much of the
 * way through the scroll, while a length ("1000px") is that far in.
 */
export const parseIntersection = (
    intersection: ScrollIntersection
): ScrollEdge[] => {
    const [target, container = isAbsolute(target) ? 0 : target] =
        typeof intersection === "string"
            ? intersection.trim().split(/\s+/)
            : ([] as ScrollEdge[]).concat(intersection)
    return [target, container]
}

/**
 * An edge as px from the start of a box `length` px long.
 */
export const resolveEdge = (edge: ScrollEdge, length: number): number => {
    const name = edge + ""
    const n = parseFloat(name)
    return name in namedEdges
        ? namedEdges[name] * length
        : name.endsWith("px")
        ? n
        : name.endsWith("%")
        ? (n / 100) * length
        : name.endsWith("vw")
        ? (n / 100) * innerWidth
        : name.endsWith("vh")
        ? (n / 100) * innerHeight
        : n * length
}

/**
 * An edge as a fraction of its box, or NaN for absolute lengths.
 */
export const edgeFraction = (edge: ScrollEdge): number =>
    isAbsolute(edge) ? NaN : resolveEdge(edge, 1)

/**
 * The element whose scroll metrics describe the page.
 */
export const pageElement = () =>
    document.scrollingElement || document.documentElement

export const isPage = (container: any) =>
    !container ||
    container === window ||
    container === document.documentElement ||
    container === pageElement()
