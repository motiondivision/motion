import { animateSingleValue } from "../animation/animate/single-value"
import type { ValueAnimationTransition } from "../animation/types"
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
    transition?: ValueAnimationTransition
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
 * have stopped.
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
    const target = value.get() + velocity * power

    return animateSingleValue(
        value,
        target,
        reduced
            ? { duration: 0 }
            : {
                  type: "spring",
                  visualDuration: 0.45,
                  bounce: 0,
                  restDelta: 0.0005,
                  restSpeed: 0.005,
                  ...transition,
                  velocity,
              }
    )
}
