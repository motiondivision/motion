import type {
    AnyResolvedKeyframe,
    Easing,
    KeyframeGenerator,
    ValueAnimationOptions,
} from "../animation/types"
import { easingDefinitionToFunction } from "../easing/map"
import { easeInOut } from "../easing/named"
import { isEasingArray } from "../easing/utils"
import { MotionGlobalConfig } from "../config"
import { getMixer } from "../mix/index"
import { interpolate } from "../mix/interpolate"
import { clamp } from "../utils/clamp"
import { mixNumber } from "../utils/mix-number"

/**
 * What a tween between two keyframes needs to blend them: their easing,
 * and their mixer (or, for numbers, the numbers).
 */
export interface Blend {
    ease_?: (p: number) => number
    mix_?: (p: number) => any
    from_?: any
    to_?: any
}

/**
 * The value of a two-keyframe tween at progress `p` (0-1).
 */
export const blend = (b: Blend, p: number) => {
    p = b.ease_!(p)
    return b.mix_ ? b.mix_(p) : mixNumber(b.from_, b.to_, p)
}

/**
 * A tween through any number of keyframes over `duration` ms, with one
 * easing for every segment or one per segment, and optional `times`
 * (0-1 offsets per keyframe).
 */
export function keyframes<T extends AnyResolvedKeyframe>({
    keyframes: values,
    duration = 300,
    times,
    ease = easeInOut,
    mixer,
}: Partial<ValueAnimationOptions<T>> & {
    keyframes: T[]
}): KeyframeGenerator<T> {
    const last = values.length - 1
    const easings = (
        isEasingArray(ease) ? ease : values.slice(1).map(() => ease)
    ).map((e) => easingDefinitionToFunction(e as Easing))

    const state = { done: false, value: values[0] }
    const custom = typeof values[0] === "number" ? undefined : mixer
    const generator: KeyframeGenerator<T> & Blend = {
        calculatedDuration: duration,
        next: (t) => {
            state.value = sample(t)
            state.done = t >= duration
            return state
        },
        toString: () => "",
    }
    let sample: (t: number) => any

    /**
     * Two keyframes with the default mixer blend without a lookup, and
     * animations ticking them copy what `blend()` needs.
     */
    if (
        last === 1 &&
        !times &&
        duration > 0 &&
        !(custom || MotionGlobalConfig.mix)
    ) {
        const from: any = values[0]
        const to: any = values[1]
        generator.ease_ = easings[0]
        generator.from_ = from
        generator.to_ = to
        if (typeof from !== "number") generator.mix_ = getMixer(from)(from, to)
        sample = (t) => blend(generator, clamp(0, 1, t / duration))
    } else {
        const offsets = times || values.map((_, i) => i / last)
        sample = interpolate(
            offsets.map((offset) => offset * duration),
            values,
            /**
             * Numbers always blend numerically.
             */
            { ease: easings, mixer: custom as any }
        )
    }

    return generator
}
