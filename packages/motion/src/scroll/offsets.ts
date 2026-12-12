import type { ScrollEdge, ScrollIntersection, ScrollOffset } from "./types"

export const defaultOffset: ScrollOffset = ["start start", "end end"]

const namedEdges: Record<string, number> = { start: 0, center: 0.5, end: 1 }

/**
 * An intersection as its target and container edges.
 */
export const parseIntersection = (
    intersection: ScrollIntersection
): ScrollEdge[] => {
    const [target, container = target] =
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
    /px|v[wh]$/.test(edge + "") ? NaN : resolveEdge(edge, 1)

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
