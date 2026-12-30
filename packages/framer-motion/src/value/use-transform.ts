"use client"

import {
    AnyResolvedKeyframe,
    defaultOffset,
    MotionValue,
    transform,
    TransformOptions,
} from "motion-dom"
import { useConstant } from "../utils/use-constant"
import { useCombineMotionValues } from "./use-combine-values"
import { useComputed } from "./use-computed"

export type InputRange = number[]
type SingleTransformer<I, O> = (input: I) => O
type MultiTransformer<I, O> = (input: I[]) => O
type Transformer<I, O> =
    | SingleTransformer<I, O>
    /**
     * Ideally, this would be typed <I, O> in all instances, but to type this
     * more accurately requires the tuple support in TypeScript 4:
     * https://gist.github.com/InventingWithMonster/c4d23752a0fae7888596c4ff6d92733a
     */
    | MultiTransformer<AnyResolvedKeyframe, O>

interface OutputMap<O> {
    [key: string]: O[]
}

/**
 * An output map is an object of output ranges. Transform options can
 * also hold an array (`ease`), but only ever an array of functions.
 */
const isOutputMap = (v: any) =>
    v &&
    Object.values(v).some(
        (r) => Array.isArray(r) && r.length && typeof r[0] !== "function"
    )

/**
 * Create a `MotionValue` that maps a `MotionValue` with an input range of
 * `0` to `1` into an output range.
 *
 * With no input range, the input range is evenly spaced from `0` to `1`,
 * with one entry for each value in `outputRange`.
 *
 * ```jsx
 * const { scrollYProgress } = useScroll()
 *
 * // Same as useTransform(scrollYProgress, [0, 0.5, 1], [0, 1, 0])
 * const opacity = useTransform(scrollYProgress, [0, 1, 0])
 * ```
 *
 * @public
 */
export function useTransform<O>(
    value: MotionValue<number>,
    outputRange: O[],
    options?: TransformOptions<O>
): MotionValue<O>

/**
 * Create multiple `MotionValue`s that transform the output of another `MotionValue` by mapping it from one range of values into multiple output ranges.
 *
 * @remarks
 *
 * This is useful when you want to derive multiple values from a single input value.
 * The keys of the output map must remain constant across renders.
 *
 * ```jsx
 * export const MyComponent = () => {
 *   const x = useMotionValue(0)
 *   const { opacity, scale } = useTransform(x, [0, 100], {
 *     opacity: [0, 1],
 *     scale: [0.5, 1]
 *   })
 *
 *   return (
 *     <motion.div style={{ opacity, scale, x }} />
 *   )
 * }
 * ```
 *
 * @param inputValue - `MotionValue`
 * @param inputRange - A linear series of numbers (either all increasing or decreasing)
 * @param outputMap - An object where keys map to output ranges. Each output range must be the same length as `inputRange`.
 * @param options - Transform options applied to all outputs
 *
 * @returns An object with the same keys as `outputMap`, where each value is a `MotionValue`
 *
 * @public
 */
export function useTransform<T extends Record<string, any[]>>(
    inputValue: MotionValue<number>,
    inputRange: InputRange,
    outputMap: T,
    options?: TransformOptions<T[keyof T][number]>
): { [K in keyof T]: MotionValue<T[K][number]> }

/**
 * Create a `MotionValue` that transforms the output of another `MotionValue` by mapping it from one range of values into another.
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
 *
 * The input range must be a linear series of numbers. The output range
 * can be any value type supported by Motion: numbers, colors, shadows, etc.
 *
 * Every value in the output range must be of the same type and in the same format.
 *
 * ```jsx
 * export const MyComponent = () => {
 *   const x = useMotionValue(0)
 *   const xRange = [-200, -100, 100, 200]
 *   const opacityRange = [0, 1, 1, 0]
 *   const opacity = useTransform(x, xRange, opacityRange)
 *
 *   return (
 *     <motion.div
 *       animate={{ x: 200 }}
 *       style={{ opacity, x }}
 *     />
 *   )
 * }
 * ```
 *
 * @param inputValue - `MotionValue`
 * @param inputRange - A linear series of numbers (either all increasing or decreasing)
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
export function useTransform<I, O>(
    value: MotionValue<number>,
    inputRange: InputRange,
    outputRange: O[],
    options?: TransformOptions<O>
): MotionValue<O>

/**
 * Create multiple `MotionValue`s from a single `MotionValue` with an input
 * range of `0` to `1`.
 *
 * With no input range, each output range is mapped from an evenly spaced
 * input range from `0` to `1`, with one entry for each of its values.
 *
 * ```jsx
 * const { scrollYProgress } = useScroll()
 * const { opacity, scale } = useTransform(scrollYProgress, {
 *   opacity: [0, 1],
 *   scale: [0.5, 1, 0.5]
 * })
 * ```
 *
 * @public
 */
export function useTransform<T extends Record<string, any[]>>(
    inputValue: MotionValue<number>,
    outputMap: T,
    options?: TransformOptions<T[keyof T][number]>
): { [K in keyof T]: MotionValue<T[K][number]> }

/**
 * Create a `MotionValue` that transforms the output of another `MotionValue` through a function.
 * In this example, `y` will always be double `x`.
 *
 * ```jsx
 * export const MyComponent = () => {
 *   const x = useMotionValue(10)
 *   const y = useTransform(x, value => value * 2)
 *
 *   return <motion.div style={{ x, y }} />
 * }
 * ```
 *
 * @param input - A `MotionValue` that will pass its latest value through `transform` to update the returned `MotionValue`.
 * @param transform - A function that accepts the latest value from `input` and returns a new value.
 * @returns `MotionValue`
 *
 * @public
 */
export function useTransform<I, O>(
    input: MotionValue<I>,
    transformer: SingleTransformer<I, O>
): MotionValue<O>

/**
 * Pass an array of `MotionValue`s and a function to combine them. In this example, `z` will be the `x` multiplied by `y`.
 *
 * ```jsx
 * export const MyComponent = () => {
 *   const x = useMotionValue(0)
 *   const y = useMotionValue(0)
 *   const z = useTransform([x, y], ([latestX, latestY]) => latestX * latestY)
 *
 *   return <motion.div style={{ x, y, z }} />
 * }
 * ```
 *
 * @param input - An array of `MotionValue`s that will pass their latest values through `transform` to update the returned `MotionValue`.
 * @param transform - A function that accepts the latest values from `input` and returns a new value.
 * @returns `MotionValue`
 *
 * @public
 */
export function useTransform<I, O>(
    input:
        | MotionValue<string>[]
        | MotionValue<number>[]
        | MotionValue<AnyResolvedKeyframe>[],
    transformer: MultiTransformer<I, O>
): MotionValue<O>
export function useTransform<I, O>(transformer: () => O): MotionValue<O>

export function useTransform<I, O, K extends string>(
    input:
        | MotionValue<I>
        | MotionValue<string>[]
        | MotionValue<number>[]
        | MotionValue<AnyResolvedKeyframe>[]
        | (() => O),
    inputRangeOrTransformer?:
        | InputRange
        | O[]
        | OutputMap<O>
        | Transformer<I, O>,
    outputRangeOrMap?: O[] | OutputMap<O> | TransformOptions<O>,
    options?: TransformOptions<O>
): MotionValue<O> | { [key in K]: MotionValue<O> } {
    if (typeof input === "function") {
        return useComputed(input)
    }

    const isTransformer = typeof inputRangeOrTransformer === "function"
    let inputRange: InputRange | undefined

    if (!isTransformer) {
        /**
         * With no input range, the second argument is the output range or
         * map and the third is the options. A fourth argument means the
         * input range was passed.
         */
        if (
            !options &&
            !Array.isArray(outputRangeOrMap) &&
            !isOutputMap(outputRangeOrMap)
        ) {
            options = outputRangeOrMap as TransformOptions<O>
            outputRangeOrMap = inputRangeOrTransformer as O[] | OutputMap<O>
            inputRangeOrTransformer = undefined
        }

        if (!Array.isArray(outputRangeOrMap)) {
            return useMapTransform(
                input as MotionValue<number>,
                inputRangeOrTransformer as InputRange | undefined,
                outputRangeOrMap as OutputMap<O>,
                options
            ) as { [key in K]: MotionValue<O> }
        }

        inputRange =
            (inputRangeOrTransformer as InputRange) ||
            defaultOffset(outputRangeOrMap)
    }

    const outputRange = outputRangeOrMap as O[]
    const transformer = isTransformer
        ? (inputRangeOrTransformer as Transformer<I, O>)
        : transform(inputRange!, outputRange, options)

    const result = Array.isArray(input)
        ? useListTransform(
              input,
              transformer as MultiTransformer<AnyResolvedKeyframe, O>
          )
        : useListTransform([input], ([latest]) =>
              (transformer as SingleTransformer<I, O>)(latest)
          )

    const inputAccelerate = !Array.isArray(input)
        ? (input as MotionValue).accelerate
        : undefined

    if (
        inputAccelerate &&
        !inputAccelerate.isTransformed &&
        inputRange &&
        options?.clamp !== false &&
        // WAAPI can't call a mixer
        !options?.mixer
    ) {
        const ease = options?.ease

        /**
         * WAAPI fills missing 0 and 1 offsets with the underlying value, so
         * hold the end values to match the clamped transform.
         */
        result.accelerate = {
            ...inputAccelerate,
            times: [0, ...inputRange, 1],
            keyframes: [
                outputRange[0],
                ...outputRange,
                outputRange[outputRange.length - 1],
            ],
            isTransformed: true,
            ...(ease
                ? { ease: Array.isArray(ease) ? [ease[0], ...ease] : ease }
                : {}),
        }
    }

    return result
}

function useListTransform<I, O>(
    values: MotionValue<I>[],
    transformer: MultiTransformer<I, O>
): MotionValue<O> {
    const latest = useConstant<I[]>(() => [])

    return useCombineMotionValues(values, () => {
        latest.length = 0
        const numValues = values.length
        for (let i = 0; i < numValues; i++) {
            latest[i] = values[i].get()
        }

        return transformer(latest)
    })
}

function useMapTransform<O>(
    inputValue: MotionValue<number>,
    inputRange: InputRange | undefined,
    outputMap: OutputMap<O>,
    options?: TransformOptions<O>
): { [key: string]: MotionValue<O> } {
    /**
     * Capture keys once to ensure hooks are called in consistent order.
     */
    const keys = useConstant(() => Object.keys(outputMap))
    const output = useConstant<{ [key: string]: MotionValue<O> }>(() => ({}))

    for (const key of keys) {
        output[key] = useTransform(
            inputValue,
            inputRange as InputRange,
            outputMap[key],
            options
        )
    }

    return output
}
