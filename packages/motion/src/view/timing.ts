/** A transition, `animate()` options or view options (any of their keys). */
type Transition = { [key: string]: any }
import { mapEasingToNativeEasing } from "../easing/native"
import { applyGeneratorOptions } from "../generators/apply"

export interface ViewTiming {
    delay: number
    duration: number
    easing: string
}

/**
 * `override` over `defaults`. An override with its own `duration` but no
 * `type` is a tween, so an inherited generator doesn't stretch it.
 */
export const mergeTransition = (
    defaults: Transition,
    override: Transition = {}
): Transition => {
    const merged = { ...defaults, ...override }
    if (override.duration !== undefined && !override.type) {
        merged.type = merged.visualDuration = undefined
    }
    return merged
}

/**
 * A Motion transition (seconds) as WAAPI timing (milliseconds) for the
 * `index`-th of `total` layers. Generators (`type: spring`) give their
 * settle duration and a linear() easing; string types are ignored.
 */
export const toViewTiming = (
    options: Transition,
    index = 0,
    total = 1
): ViewTiming => {
    const { delay = 0, type, duration } = options
    const { duration: ms, ease } = applyGeneratorOptions({
        ...options,
        type: typeof type === "function" ? type : undefined,
        duration: duration && duration * 1000,
    })
    return {
        delay:
            (typeof delay === "function" ? delay(index, total) : delay) * 1000,
        duration: ms!,
        easing: mapEasingToNativeEasing(ease, ms!) as string,
    }
}

/**
 * Timing of a crossfade that goes with `timing`: linear, and over a
 * spring's visual duration rather than its settle.
 */
export const toFadeTiming = (
    { type, visualDuration }: Transition,
    timing: ViewTiming
): ViewTiming => ({
    ...timing,
    easing: "linear",
    duration:
        typeof type === "function" && visualDuration
            ? visualDuration * 1000
            : timing.duration,
})
