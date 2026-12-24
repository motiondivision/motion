import { clamp } from "motion-utils"
import { motionValue, type MotionValue } from "."

/**
 * Where a value can come to rest: every multiple of a step, a list of
 * points, or a function that returns the resting point for a position.
 */
export type SnapPoints = number | number[] | ((v: number) => number)

/**
 * The resting point nearest `v`. Pure: it reads nothing but its
 * arguments, so it runs in Node.
 */
export function resolveSnap(points: SnapPoints, v: number): number {
    if (typeof points === "function") return points(v)
    if (typeof points === "number") return Math.round(v / points) * points

    let nearest = points[0]
    for (const point of points) {
        if (Math.abs(point - v) < Math.abs(nearest - v)) nearest = point
    }
    return nearest
}

/**
 * Give a value resting points. `animate()` and gesture releases aim for
 * the resting point nearest their own target, within the value's limits
 * from `constrain()`. Each input keeps its own physics: a drag's throw
 * still decides how far it travels, then lands on a resting point.
 *
 * ```javascript
 * const range = constrain(0, { min: 0, max: 10, elastic: true })
 * const position = snap(range, 1)
 *
 * animate(position, 7.4) // Lands on 7
 * position.destination(7.4) // 7, without moving
 * ```
 *
 * `set()` and `jump()` still place the value anywhere.
 *
 * Returns the value it was given, or a new one for a number.
 *
 * @public
 */
export function snap(
    value: number | MotionValue<number>,
    points: SnapPoints
): MotionValue<number> {
    const snapped = typeof value === "number" ? motionValue(value) : value

    snapped.destination = (v: number) => {
        const { min = -Infinity, max = Infinity } = snapped.limits || {}
        return clamp(min, max, resolveSnap(points, clamp(min, max, v)))
    }

    return snapped
}
