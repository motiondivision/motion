import { MotionValue } from "."
import { defaultOffset } from "../animation/keyframes/offsets/default"
import { transform, TransformOptions } from "../utils/transform"
import { transformValue } from "./transform-value"

export type MapInputRange = number[]

/**
 * Create a `MotionValue` that maps the output of another `MotionValue` by
 * mapping it from one range of values into another.
 *
 * @remarks
 *
 * Given an input range of `[-200, -100, 100, 200]` and an output range of
 * `[0, 1, 1, 0]`, the returned `MotionValue` will:
 *
 * - When provided a value between `-200` and `-100`, will return a value between `0` and  `1`.
 * - When provided a value between `-100` and `100`, will return `1`.
 * - When provided a value between `100` and `200`, will return a value between `1` and  `0`
 *
 * The input range must be a linear series of numbers. The output range
 * can be any value type supported by Motion: numbers, colors, shadows, etc.
 *
 * Every value in the output range must be of the same type and in the same format.
 *
 * ```jsx
 * const x = motionValue(0)
 * const xRange = [-200, -100, 100, 200]
 * const opacityRange = [0, 1, 1, 0]
 * const opacity = mapValue(x, xRange, opacityRange)
 * ```
 *
 * If `inputRange` is omitted, it defaults to an evenly spaced range from
 * `0` to `1`, with one entry for each value in `outputRange`:
 *
 * ```jsx
 * // Same as mapValue(progress, [0, 0.5, 1], [0, 1, 0])
 * const opacity = mapValue(progress, [0, 1, 0])
 * ```
 *
 * @param inputValue - `MotionValue`
 * @param inputRange - A linear series of numbers (either all increasing or decreasing). Optional, defaults to an evenly spaced range from `0` to `1`.
 * @param outputRange - A series of numbers, colors or strings. Must be the same length as `inputRange`.
 * @param options -
 *
 *  - clamp: boolean. Clamp values to within the given range. Defaults to `true`
 *  - ease: EasingFunction[]. Easing functions to use on the interpolations between each value in the input and output ranges. If provided as an array, the array must be one item shorter than the input and output ranges, as the easings apply to the transition between each.
 *
 * @returns `MotionValue`
 *
 * @public
 */
export function mapValue<O>(
    inputValue: MotionValue<number>,
    inputRange: MapInputRange,
    outputRange: O[],
    options?: TransformOptions<O>
): MotionValue<O>
export function mapValue<O>(
    inputValue: MotionValue<number>,
    outputRange: O[],
    options?: TransformOptions<O>
): MotionValue<O>
export function mapValue<O>(
    inputValue: MotionValue<number>,
    inputRange: MapInputRange | O[],
    outputRange?: O[] | TransformOptions<O>,
    options?: TransformOptions<O>
): MotionValue<O> {
    if (!Array.isArray(outputRange)) {
        options = outputRange
        outputRange = inputRange as O[]
        inputRange = defaultOffset(outputRange)
    }
    const map = transform(inputRange as MapInputRange, outputRange, options)
    return transformValue(() => map(inputValue.get()))
}
