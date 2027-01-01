import { Axis, BoundingBox, Box, clamp, progress } from "motion-utils"
import { mixNumber } from "../../../utils/mix/number"
import type { DragElastic } from "../types"

/**
 * Apply constraints to a point. These constraints are both physical along an
 * axis, and an elastic factor that determines how much to constrain the point
 * by if it does lie outside the defined parameters.
 */
export function applyConstraints(
    point: number,
    { min, max }: Partial<Axis>,
    elastic?: Axis
): number {
    if (min !== undefined && point < min) {
        return elastic ? mixNumber(min, point, elastic.min) : min
    }
    if (max !== undefined && point > max) {
        return elastic ? mixNumber(max, point, elastic.max) : max
    }

    return point
}

/**
 * The constraints of an axis when they're defined relative to where the
 * element is laid out, which is the space its x and y values are in. An
 * edge that isn't defined is left out, as inertia takes one it isn't
 * given from `dragTransition`.
 */
export function calcRelativeAxisConstraints(
    min?: number,
    max?: number
): Partial<Axis> {
    const constraints: Partial<Axis> = {}
    if (min !== undefined) constraints.min = min
    if (max !== undefined) constraints.max = max
    return constraints
}

/**
 * Calculate viewport constraints when defined as another viewport-relative axis
 */
export function calcViewportAxisConstraints(
    layoutAxis: Axis,
    constraintsAxis: Axis
) {
    const min = constraintsAxis.min - layoutAxis.min
    const max = constraintsAxis.max - layoutAxis.max

    // When the draggable is larger than its container, the edges swap.
    return min > max ? { min: max, max: min } : { min, max }
}

/**
 * Calculate viewport constraints when defined as another viewport-relative box
 */
export function calcViewportConstraints(layoutBox: Box, constraintsBox: Box) {
    return {
        x: calcViewportAxisConstraints(layoutBox.x, constraintsBox.x),
        y: calcViewportAxisConstraints(layoutBox.y, constraintsBox.y),
    }
}

/**
 * Keep the dragged point at the same fraction of its travel on resize.
 * With no travel on this axis, start from the middle of the new range.
 */
export function calcDragProgress(value: number, { min, max }: Partial<Axis>) {
    if (min === undefined || max === undefined || min === max) return 0.5
    return clamp(0, 1, progress(min, max, value))
}

export const defaultElastic = 0.35
/**
 * Accepts a dragElastic prop and returns resolved elastic values for each axis.
 */
export function resolveDragElastic(
    dragElastic: DragElastic = defaultElastic
): Box {
    if (dragElastic === false) {
        dragElastic = 0
    } else if (dragElastic === true) {
        dragElastic = defaultElastic
    }

    const elastic = dragElastic
    const edge = (side: keyof BoundingBox) =>
        typeof elastic === "number" ? elastic : elastic[side] || 0

    return {
        x: { min: edge("left"), max: edge("right") },
        y: { min: edge("top"), max: edge("bottom") },
    }
}
