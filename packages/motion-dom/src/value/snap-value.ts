import { clamp } from "motion-utils"
import { animateSingleValue } from "../animation/animate/single-value"
import { motionValue, type MotionValue } from "."

/**
 * Where a value can come to rest: every multiple of a step, a list of
 * points, or a function that returns the resting point for a position.
 */
export type SnapPoints = number | number[] | ((v: number) => number)

/**
 * The points each value from `snap()` was given, so `paginate()` can step
 * between them.
 */
export const snapPoints = new WeakMap<MotionValue<number>, SnapPoints>()

/**
 * The resting point nearest `v`, between `min` and `max` where any
 * resting point is. Pure: it reads nothing but its arguments, so it runs
 * in Node.
 */
export function resolveSnap(
    points: SnapPoints,
    v: number,
    min = -Infinity,
    max = Infinity
): number {
    v = clamp(min, max, v)
    if (typeof points === "function") return clamp(min, max, points(v))
    if (typeof points === "number") {
        const step = Math.abs(points)
        /**
         * Allow for float error, so a step of 0.2 still rests on a max
         * of 0.6 (3 * 0.2 = 0.6000000000000001).
         */
        const error = step * 1e-9
        let point = Math.round(v / step) * step
        if (point - max > error) point = Math.floor(max / step) * step
        if (min - point > error) point = Math.ceil(min / step) * step
        return point - max > error ? v : clamp(min, max, point)
    }

    const inside = points.filter((p) => p >= min && p <= max)
    if (!inside.length) return v
    let nearest = inside[0]
    for (const point of inside) {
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
 * `set()` moves the value, then it settles on the nearest resting point,
 * as a value from `constrain()` settles back inside its limits.
 * `jump()` places it exactly, without settling. A gesture holds it where
 * the gesture puts it, and its release lands on a resting point.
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

    snapPoints.set(snapped, points)
    snapped.destination = (v: number) => {
        const { min, max } = snapped.limits || {}
        return resolveSnap(points, v, min, max)
    }

    /**
     * A value from constrain() settles on a resting point itself, as
     * it settles inside its limits. Any other value settles here, after
     * a set() while nothing animates or holds it.
     */
    if (!snapped.limits) {
        let placing = false

        const jump = snapped.jump.bind(snapped)
        snapped.jump = (v, endAnimation) => {
            placing = true
            jump(v, endAnimation)
            placing = false
        }

        snapped.on("change", (v) => {
            if (snapped.holder || placing || snapped.isAnimating()) return
            if (snapped.destination!(v) !== v) {
                animateSingleValue(snapped, v, {
                    type: "spring",
                    visualDuration: 0.3,
                    bounce: 0,
                })
            }
        })
    }

    return snapped
}
