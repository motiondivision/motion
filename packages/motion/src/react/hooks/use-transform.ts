import type { EasingFunction } from "../../animation/types"
import { interpolate, type InterpolateOptions } from "../../mix/interpolate"
import { noop } from "../../utils/noop"
import type { MotionValue } from "../../value/index"
import { useConstant } from "../utils/use-constant"
import { useComputed } from "./use-computed"
import type { ValueAccelerate } from "./use-scroll"

export type TransformOptions<O> = InterpolateOptions<O>

type Transformer<I, O> = (latest: I) => O

/**
 * Maps `input` through the ranges. Where `input` is a scroll progress
 * that can play on a native scroll timeline, so can the result (unless
 * a custom mixer or `clamp: false` needs JavaScript).
 */
const useMapped = <O>(
    input: MotionValue<number>,
    inputRange: number[],
    outputRange: O[],
    options: TransformOptions<O> = {}
): MotionValue<O> => {
    const map = interpolate(inputRange, outputRange, options)
    const value = useComputed(() => map(input.get()), true)

    useConstant(() => {
        const accelerate: ValueAccelerate | undefined = (input as any)
            .accelerate
        const { ease, mixer, clamp } = options
        const last = inputRange.length - 1
        if (
            accelerate &&
            !accelerate.isMapped_ &&
            !mixer &&
            clamp !== false &&
            inputRange.every((v, i) => v >= (inputRange[i - 1] ?? 0) && v <= 1)
        ) {
            /**
             * Padded to offsets 0 and 1, so the end values hold over the
             * whole timeline. An extra leading easing keeps each easing on
             * its own segment.
             */
            ;(value as any).accelerate = {
                ...accelerate,
                times: [0, ...inputRange, 1],
                keyframes: [outputRange[0], ...outputRange, outputRange[last]],
                ease: ease
                    ? [
                          noop,
                          ...(Array.isArray(ease)
                              ? ease
                              : inputRange
                                    .slice(1)
                                    .map((): EasingFunction => ease)),
                      ]
                    : noop,
                isMapped_: true,
            }
            accelerate.attach_(value)
        }
    })

    return value
}

/**
 * A motion value computed from other motion values:
 *
 * - `useTransform(() => x.get() * 2)`: recomputed (once per frame) when a
 *   motion value read with `get()` changes;
 * - `useTransform(x, (v) => v * 2)` and `useTransform([x, y], ([x, y]) =>
 *   x * y)`;
 * - `useTransform(x, inputRange, outputRange, options?)`: maps `x` from
 *   one range to the other, like `transform()`;
 * - `useTransform(x, inputRange, { a: outputRange, ... }, options?)`: one
 *   mapped motion value per key.
 */
export function useTransform<O>(transformer: () => O): MotionValue<O>
export function useTransform<I, O>(
    input: MotionValue<I>,
    transformer: Transformer<I, O>
): MotionValue<O>
export function useTransform<I, O>(
    input: MotionValue<I>[] | MotionValue<any>[],
    transformer: Transformer<I[], O> | Transformer<any, O>
): MotionValue<O>
export function useTransform<O>(
    input: MotionValue<number>,
    inputRange: number[],
    outputRange: O[],
    options?: TransformOptions<O>
): MotionValue<O>
export function useTransform<M extends Record<string, any[]>>(
    input: MotionValue<number>,
    inputRange: number[],
    outputMap: M,
    options?: TransformOptions<M[keyof M][number]>
): { [K in keyof M]: MotionValue<M[K][number]> }
export function useTransform(
    input: any,
    rangeOrTransformer?: any,
    output?: any,
    options?: any
): any {
    if (typeof input === "function") return useComputed(input)
    if (typeof rangeOrTransformer === "function") {
        const isList = Array.isArray(input)
        return useComputed(
            isList
                ? () =>
                      rangeOrTransformer(
                          input.map((value: MotionValue) => value.get())
                      )
                : () => rangeOrTransformer(input.get()),
            !isList
        )
    }
    if (Array.isArray(output)) {
        return useMapped(input, rangeOrTransformer, output, options)
    }
    // The keys of the first render's output map are kept.
    const keys = useConstant(() => Object.keys(output))
    const values: Record<string, MotionValue> = {}
    for (const key of keys) {
        values[key] = useMapped(input, rangeOrTransformer, output[key], options)
    }
    return useConstant(() => values)
}
