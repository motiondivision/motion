import { Edge, Intersection, ProgressIntersection } from "../types"
import { namedEdges, resolveEdge } from "./edge"

export function resolveOffset(
    offset: Edge | Intersection | ProgressIntersection,
    containerLength: number,
    targetLength: number,
    targetInset: number
) {
    let target: Edge = 0
    let container: Edge = 0

    if (typeof offset === "string") {
        /**
         * A named edge like "end" applies to both the target and container.
         * A length like "100px" only applies to the target, leaving the
         * container at 0.
         */
        const edges = offset.trim().split(" ") as Edge[]
        target = edges[0]
        container = edges[1] ?? (target in namedEdges ? target : 0)
    } else if (Array.isArray(offset)) {
        target = offset[0]
        container = offset[1]
    } else if (typeof offset === "number") {
        target = container = offset
    }

    return (
        resolveEdge(target, targetLength, targetInset) -
        resolveEdge(container, containerLength)
    )
}
