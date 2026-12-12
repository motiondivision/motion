import type { KeyframeGenerator } from "../animation/types"

/**
 * Generators are sampled up to this long (ms) when their duration is
 * calculated; longer ones count as infinite.
 */
export const maxGeneratorDuration = 20000

/**
 * The duration (ms, in 50 ms steps) a generator takes to finish, or
 * Infinity.
 */
export const calcGeneratorDuration = (
    generator: KeyframeGenerator<any>
): number => {
    let duration = 0
    let state = generator.next(0)
    while (!state.done && duration < maxGeneratorDuration) {
        state = generator.next((duration += 50))
    }
    return duration >= maxGeneratorDuration ? Infinity : duration
}

/**
 * The generator's calculated duration, or its sampled duration capped at
 * the maximum.
 */
export const getGeneratorDuration = (generator: KeyframeGenerator<any>) =>
    generator.calculatedDuration ??
    Math.min(calcGeneratorDuration(generator), maxGeneratorDuration)
