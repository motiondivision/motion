import { clamp } from "motion-utils"
import { spring } from "../animation/generators/spring"
import type { SpringOptions } from "../animation/types"
import { cancelFrame, frame } from "../frameloop"
import { time } from "../frameloop/sync-time"
import type { MotionValue } from "../value"

export interface ReleaseOptions {
    /**
     * Whether to carry the gesture's velocity. Without momentum, a
     * release still comes to rest on a resting point within limits.
     * Defaults to `true`.
     */
    momentum?: boolean

    /**
     * How far a throw travels: the value's velocity, per second, times
     * `power`. Defaults to `0.35`.
     */
    power?: number

    /**
     * The spring the value comes to rest with.
     */
    transition?: SpringOptions
}

export const prefersReducedMotion = () =>
    typeof matchMedia !== "undefined" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches

/**
 * Release a value a gesture held. Project where its velocity would carry
 * it, then spring there with that velocity. The value's own rules
 * (resting points from `snap()` or `paginate()`, limits from
 * `constrain()`) decide where it comes to rest, as they do for
 * `animate()`. The release only decides how far it was thrown.
 *
 * A spring, rather than inertia aimed at a resting point, keeps the
 * velocity continuous when the resting point isn't where inertia would
 * have stopped. It runs the spring generator on the frame loop, as
 * `constrain()`'s settle does, so a drag doesn't bring in the
 * animation engine.
 */
export function releaseValue(
    value: MotionValue<number>,
    velocity: number,
    { momentum = true, power = 0.35, transition }: ReleaseOptions = {}
) {
    /**
     * With reduced motion, a release lands on the nearest resting point
     * at once, without a throw.
     */
    const reduced = prefersReducedMotion()
    if (!momentum || reduced || !isFinite(velocity)) velocity = 0

    const from = value.get()
    const projected = from + velocity * power
    const { min = -Infinity, max = Infinity } = value.limits || {}
    const target = value.destination
        ? value.destination(projected)
        : clamp(min, max, projected)

    value.stop()
    if (reduced) return value.set(target)
    if (target === from && !velocity) return

    const generator = spring({
        keyframes: [from, target],
        velocity,
        visualDuration: 0.45,
        bounce: 0,
        restDelta: 0.0005,
        restSpeed: 0.005,
        ...transition,
    })
    const start = time.now()
    const stop = () => {
        cancelFrame(tick)
        if (value.animation === animation) value.animation = undefined
    }
    const animation = { stop } as any
    const tick = () => {
        const { value: v, done } = generator.next(time.now() - start)
        value.set(v)
        if (done) {
            stop()
            ;(value as any).events?.animationComplete?.notify()
        }
    }
    value.animation = animation
    /**
     * It starts where the gesture stretched the value: don't stretch again.
     */
    if (value.limits) value.limits.free = animation
    frame.update(tick, true)
}
