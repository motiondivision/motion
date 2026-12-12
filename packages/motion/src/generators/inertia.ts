import type { InertiaOptions, KeyframeGenerator } from "../animation/types"
import { spring } from "./spring"

export interface InertiaGeneratorOptions extends InertiaOptions {
    keyframes: number[]
    [key: string]: any
}

/**
 * Decelerates from `velocity` (units/s) towards a target projected from it
 * (`origin + power * velocity`, adjusted by `modifyTarget`). Crossing `min`
 * or `max`, or starting outside them, hands over to a spring that settles
 * on the boundary.
 */
export function inertia({
    keyframes,
    velocity = 0,
    power = 0.8,
    timeConstant = 700,
    bounceDamping = 10,
    bounceStiffness = 500,
    modifyTarget,
    min,
    max,
    restDelta = 0.5,
    restSpeed,
}: InertiaGeneratorOptions): KeyframeGenerator<number> {
    const origin = keyframes[0]
    const state = { done: false, value: origin }

    const isOutOfBounds = (v: number) =>
        (min !== undefined && v < min) || (max !== undefined && v > max)

    const nearestBoundary = (v: number) =>
        min === undefined
            ? max!
            : max === undefined || Math.abs(min - v) < Math.abs(max - v)
            ? min
            : max!

    const bounce = (from: number, v: number) =>
        spring({
            keyframes: [from, nearestBoundary(from)],
            velocity: v,
            damping: bounceDamping,
            stiffness: bounceStiffness,
            restDelta,
            restSpeed,
        })

    let amplitude = power * velocity
    const ideal = origin + amplitude
    const target = modifyTarget === undefined ? ideal : modifyTarget(ideal)
    amplitude = target - origin

    /**
     * When the deceleration crosses a boundary, and the spring that takes
     * over from there.
     */
    let boundaryTime = 0
    let boundarySpring: KeyframeGenerator<number> | undefined

    if (isOutOfBounds(origin)) {
        boundarySpring = bounce(origin, velocity)
    } else if (isOutOfBounds(target)) {
        const boundary = nearestBoundary(target)
        const t = -timeConstant * Math.log(1 - (boundary - origin) / amplitude)
        boundaryTime = t
        boundarySpring = bounce(
            boundary,
            (amplitude / timeConstant) * Math.exp(-t / timeConstant) * 1000
        )
    }

    return {
        calculatedDuration: null,
        next: (t) => {
            if (boundarySpring && t >= boundaryTime) {
                return boundarySpring.next(t - boundaryTime)
            }
            const delta = amplitude * Math.exp(-t / timeConstant)
            state.done = Math.abs(delta) <= restDelta
            state.value = state.done ? target : origin + (amplitude - delta)
            return state
        },
        toString: () => "",
    }
}
