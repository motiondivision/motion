import { clamp } from "motion-utils"
import { spring } from "../animation/generators/spring"
import type { SpringOptions } from "../animation/types"
import { cancelFrame, frame } from "../frameloop"
import { time } from "../frameloop/sync-time"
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
     * (an animation, or a drag), or to a resting point from `snap()`.
     * Defaults to `false`, which clamps.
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

    /**
     * An animation that writes to the value without stretching it
     * again: a drag's release, which starts past the limit where drag
     * already stretched it, and springs back by itself. Without elastic,
     * it's still clamped.
     */
    free?: unknown
}

/**
 * Create a `MotionValue` that rests within `min` and `max`.
 */
export function constrainValue(
    init: number,
    { min, max, elastic, transition }: ValueConstraintOptions = {}
): MotionValue<number> {
    const resistance = elastic === true ? defaultElastic : +(elastic || 0)
    /**
     * Shared with gestures as `value.limits`, and changed in place by
     * `paginate()` when its count changes.
     */
    const limits: ValueLimits = { min, max, elastic: resistance }
    const limitOf = (v: number) =>
        clamp(limits.min ?? -Infinity, limits.max ?? Infinity, v)
    const value = motionValue(limitOf(init))
    const axisElastic = { min: resistance, max: resistance }

    /**
     * Spring back to the limit when the value rests past it. A spring
     * generator on the frame loop, rather than animateMotionValue, keeps
     * the animation engine out of apps that only constrain values. It's
     * set as the value's animation, so stop(), a new animation or a drag
     * stops it.
     */
    let settling: unknown

    const settle = () => {
        if (value.isAnimating() || value.holder) return
        const latest = value.get()
        /**
         * With resting points from snap(), it settles on one.
         */
        const target = value.destination
            ? value.destination(latest)
            : limitOf(latest)
        if (target === latest) return

        const generator = spring({
            keyframes: [latest, target],
            stiffness: 400,
            damping: 40,
            restDelta: 0.5,
            ...transition,
            velocity: value.getVelocity(),
        })
        const startTime = time.now()
        const stop = () => {
            cancelFrame(tick)
            if (value.animation === animation) value.animation = undefined
        }
        const animation = { stop } as any
        const tick = () => {
            // Something else took the value, e.g. a drag caught it
            if (value.animation !== animation) return stop()
            const { value: v, done } = generator.next(time.now() - startTime)
            value.updateAndNotify(v)
            done && stop()
        }

        value.animation = settling = animation
        frame.update(tick, true)
    }

    value.limits = limits

    /**
     * An animation can write once more as it stops, to where it was. That
     * write was already limited, and whatever stopped it holds the value.
     */
    let stopping = false
    const stopValue = value.stop.bind(value)
    value.stop = () => {
        stopping = true
        stopValue()
        stopping = false
    }

    value.attach(
        (v, set) => {
            const { animation } = value

            // A new write replaces the spring back from an earlier one
            if (!stopping && animation && animation === settling) value.stop()

            /**
             * A drag's release starts where drag stretched the value, so
             * it isn't stretched again. Hard limits always apply.
             */
            if (
                resistance &&
                (stopping || (animation && animation === value.limits!.free))
            ) {
                return set(v)
            }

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
