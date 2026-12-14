import type { ValueAnimationOptions } from "../animation/types"
import { generateLinearEasing, supportsLinearEasing } from "../easing/native"
import { getGeneratorDuration } from "./utils"

/**
 * Turn options whose `type` is a generator function (such as `spring`) into
 * WAAPI-ready `duration` (ms) and `ease` (a CSS `linear()` easing sampled
 * from the generator). Without linear() support, or for other types, fill
 * in the default duration and easing.
 */
export const applyGeneratorOptions = ({
    type,
    ...options
}: Partial<ValueAnimationOptions>): Partial<ValueAnimationOptions> => {
    if (typeof type === "function" && supportsLinearEasing()) {
        // Velocity is in the keyframes' units: here, in 0-100 progress.
        const { keyframes = [], velocity } = options
        const span =
            parseFloat(keyframes[keyframes.length - 1]) -
            parseFloat(keyframes[0])
        const generator = type({
            ...options,
            keyframes: [0, 100],
            velocity: velocity && span ? (velocity * 100) / span : 0,
        })
        const duration = getGeneratorDuration(generator)
        options.duration = duration
        options.ease = generateLinearEasing(
            (p: number) => generator.next(duration * p).value / 100,
            duration
        ) as any
    } else {
        options.duration ??= 300
        options.ease ??= "easeOut"
    }
    return options
}
