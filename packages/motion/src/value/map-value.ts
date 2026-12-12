import { transform, type InterpolateOptions } from "../mix/interpolate"
import type { MotionValue } from "./index"
import { transformValue } from "./transform-value"

/**
 * A read-only motion value that maps `input` from `inputRange` to
 * `outputRange` (as `transform()` does), updated when `input` changes.
 */
export const mapValue = <O>(
    input: MotionValue<number>,
    inputRange: number[],
    outputRange: O[],
    options?: InterpolateOptions<O>
): MotionValue<O> => {
    const map = transform(inputRange, outputRange, options)
    return transformValue(() => map(input.get()))
}
