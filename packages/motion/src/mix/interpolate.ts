import { MotionGlobalConfig } from "../config"
import type { EasingFunction } from "../animation/types"
import { clamp } from "../utils/clamp"
import { invariant } from "../utils/errors"
import { noop } from "../utils/noop"
import { getMixer, type Mixer } from "./index"

export interface InterpolateOptions<T> {
    /** Clamp inputs to the input range. Default true. */
    clamp?: boolean
    /** One easing for every segment, or one per segment. */
    ease?: EasingFunction | EasingFunction[]
    /** Custom mixer; returning nothing falls back to the default one. */
    mixer?: (from: T, to: T) => Mixer<T> | undefined | void
}

/**
 * Map a number from an input range to an output range of numbers, colours,
 * complex strings, arrays or objects.
 */
export function interpolate<T>(
    input: number[],
    output: T[],
    { clamp: isClamped = true, ease, mixer }: InterpolateOptions<T> = {}
): (v: number) => T {
    const length = input.length
    if (process.env.NODE_ENV !== "production") {
        invariant(
            length === output.length,
            "Both input and output ranges must be the same length",
            "range-length"
        )
    }
    if (length === 1) return () => output[0]
    if (input[0] > input[length - 1]) {
        input = [...input].reverse()
        output = [...output].reverse()
    }

    const custom = mixer || MotionGlobalConfig.mix
    const mixers: Mixer<T>[] = []
    for (let i = 0; i < length - 1; i++) {
        const from = output[i]
        const to = output[i + 1]
        const blend: Mixer<T> =
            (custom && (custom as any)(from, to)) || getMixer(from)(from, to)
        const easing = Array.isArray(ease) ? ease[i] : ease
        // Linear (noop) easing needs no wrapper.
        mixers.push(easing && easing !== noop ? (p) => blend(easing(p)) : blend)
    }

    const min = input[0]
    const max = input[length - 1]
    const first = mixers[0]

    return (v) => {
        if (isClamped) v = clamp(min, max, v)
        let i = 0
        let from = min
        let range = max - min
        let mix = first
        // One segment needs no lookup (nor reads of the arrays).
        if (length > 2) {
            while (i < length - 2 && v >= input[i + 1]) i++
            from = input[i]
            range = input[i + 1] - from
            mix = mixers[i]
        }
        /**
         * A zero-width segment is a step at its input value.
         */
        return mix(range ? (v - from) / range : v >= from ? 1 : 0)
    }
}

/**
 * `transform(input, output, options)` returns a mapping function;
 * `transform(value, input, output, options)` maps `value` at once.
 */
export function transform<T>(
    input: number[],
    output: T[],
    options?: InterpolateOptions<T>
): (v: number) => T
export function transform<T>(
    value: number,
    input: number[],
    output: T[],
    options?: InterpolateOptions<T>
): T
export function transform(a: any, b: any, c?: any, d?: any): any {
    return typeof a === "number"
        ? interpolate(b, c, d)(a)
        : interpolate(a, b, c)
}
