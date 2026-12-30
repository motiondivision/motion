import {
    clamp,
    EasingFunction,
    invariant,
    MotionGlobalConfig,
    noop,
    progress,
    reverseEasing,
} from "motion-utils"
import { mix } from "./mix"
import { Mixer, MixerFactory } from "./mix/types"

export interface InterpolateOptions<T> {
    clamp?: boolean
    ease?: EasingFunction | EasingFunction[]
    /**
     * Returns a mixer for a pair of values, or `undefined` to mix them
     * as usual.
     */
    mixer?: (from: T, to: T) => Mixer<T> | undefined
}

/**
 * Outside the loop that calls it, so a mixer without easing doesn't
 * allocate a scope for this closure.
 */
const easeMixer =
    <T>(mixer: Mixer<T>, easing: EasingFunction): Mixer<T> =>
    (p) =>
        mixer(easing(p))

function createMixers<T>(
    output: T[],
    ease?: EasingFunction | EasingFunction[],
    customMixer?: InterpolateOptions<T>["mixer"]
) {
    const mixers: Array<Mixer<T>> = []
    const mixerFactory: MixerFactory<T> = MotionGlobalConfig.mix || mix
    const numMixers = output.length - 1

    for (let i = 0; i < numMixers; i++) {
        const mixer =
            customMixer?.(output[i], output[i + 1]) ||
            mixerFactory(output[i], output[i + 1])
        const easing = Array.isArray(ease) ? ease[i] : ease

        mixers.push(easing ? easeMixer(mixer, easing) : mixer)
    }

    return mixers
}

/**
 * Create a function that maps from a numerical input array to a generic output array.
 *
 * Accepts:
 *   - Numbers
 *   - Colors (hex, hsl, hsla, rgb, rgba)
 *   - Complex (combinations of one or more numbers or strings)
 *
 * ```jsx
 * const mixColor = interpolate([0, 1], ['#fff', '#000'])
 *
 * mixColor(0.5) // 'rgba(128, 128, 128, 1)'
 * ```
 *
 * TODO Revisit this approach once we've moved to data models for values,
 * probably not needed to pregenerate mixer functions.
 *
 * @public
 */
export function interpolate<T>(
    input: number[],
    output: T[],
    { clamp: isClamp = true, ease, mixer }: InterpolateOptions<T> = {}
): (v: number) => T {
    const inputLength = input.length

    process.env.NODE_ENV !== "production" &&
        invariant(
            inputLength === output.length,
            "Both input and output ranges must be the same length",
            "range-length"
        )

    /**
     * If we're only provided a single input, we can just make a function
     * that returns the output.
     */
    if (inputLength === 1) return () => output[0]
    if (inputLength === 2 && output[0] === output[1]) return () => output[1]

    const isZeroDeltaRange = input[0] === input[1]

    /**
     * If input runs highest -> lowest, reverse both arrays. Each segment
     * now runs the other way, so its easing is reversed too.
     */
    if (input[0] > input[inputLength - 1]) {
        input = [...input].reverse()
        output = [...output].reverse()

        const eases = ease
        if (eases) {
            ease = Array.isArray(eases)
                ? input
                      .slice(1)
                      .map((_, i) =>
                          reverseEasing(eases[inputLength - 2 - i] || noop)
                      )
                : reverseEasing(eases)
        }
    }

    const mixers = createMixers(output, ease, mixer)
    const numMixers = mixers.length

    return (v: number): T => {
        if (isClamp) v = clamp(input[0], input[inputLength - 1], v)

        if (isZeroDeltaRange && v < input[0]) return output[0]

        let i = 0

        if (numMixers > 1) {
            for (; i < inputLength - 2; i++) {
                if (v < input[i + 1]) break
            }
        }

        return mixers[i](progress(input[i], input[i + 1], v))
    }
}
