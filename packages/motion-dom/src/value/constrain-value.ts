import { clamp } from "motion-utils"
import { animateMotionValue } from "../animation/interfaces/motion-value"
import type { SpringOptions } from "../animation/types"
import { frame } from "../frameloop"
import {
    applyConstraints,
    defaultElastic,
} from "../gestures/drag/utils/constraints"
import { motionValue, type MotionValue } from "."

/**
 * @public
 */
export interface ValueConstraintOptions {
    /**
     * The lowest value it rests at.
     */
    min?: number

    /**
     * The highest value it rests at.
     */
    max?: number

    /**
     * Whether the value can stretch past `min` and `max`. `true` resists
     * as `dragElastic` does by default (`0.35`). A number from `0` to `1`
     * sets the resistance: `0` stops at the limit, `1` doesn't resist.
     *
     * Every write is stretched: `set()`, `animate()` and gestures. Past a
     * limit, the value springs back to it once nothing holds it there
     * (an animation, or a drag). Defaults to `false`, which clamps.
     */
    elastic?: boolean | number

    /**
     * The spring the value returns to its limit with.
     */
    transition?: SpringOptions
}

/**
 * The limits of a value from `constrain(value, options)`, read by
 * gestures that write to it.
 */
export interface ValueLimits {
    min?: number
    max?: number
    /**
     * Resistance past a limit, `0` to clamp.
     */
    elastic: number
}

/**
 * Create a `MotionValue` that rests within `min` and `max`.
 */
export function constrainValue(
    init: number,
    { min, max, elastic, transition }: ValueConstraintOptions = {}
): MotionValue<number> {
    const limitOf = (v: number) => clamp(min ?? -Infinity, max ?? Infinity, v)
    const value = motionValue(limitOf(init))
    const resistance = elastic === true ? defaultElastic : +(elastic || 0)
    const limits = { min, max }
    const axisElastic = { min: resistance, max: resistance }

    /**
     * Spring back to the limit when the value rests past it.
     */
    const settle = () => {
        const latest = value.get()
        const target = limitOf(latest)
        if (target === latest || value.isAnimating()) return

        value.start(
            animateMotionValue("", value, target, {
                type: "spring",
                stiffness: 400,
                damping: 40,
                restDelta: 0.5,
                ...transition,
                velocity: value.getVelocity(),
            })
        )
    }

    value.limits = { min, max, elastic: resistance }

    value.attach(
        (v, set) => {
            set(
                resistance
                    ? applyConstraints(v, limits, axisElastic)
                    : limitOf(v)
            )
            settle()
        },
        () => {}
    )

    /**
     * An animation can finish past a limit, e.g. animate(x, 300). It's
     * still the value's animation as it notifies, so settle after.
     */
    value.on("animationComplete", () => frame.postRender(settle))

    return value
}
