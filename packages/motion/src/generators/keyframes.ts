import type {
    AnyResolvedKeyframe,
    Easing,
    KeyframeGenerator,
    ValueAnimationOptions,
} from "../animation/types"
import { easingDefinitionToFunction } from "../easing/map"
import { easeInOut } from "../easing/named"
import { isEasingArray } from "../easing/utils"
import { interpolate } from "../mix/interpolate"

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

    const offsets = times || values.map((_, i) => i / last)
    const state = { done: false, value: values[0] }
    const sample = interpolate(
        offsets.map((offset) => offset * duration),
        values,
        {
            ease: easings,
            /**
             * Numbers always blend numerically.
             */
            mixer: typeof values[0] === "number" ? undefined : (mixer as any),
        }
    )

    return {
        calculatedDuration: duration,
        next: (t) => {
            state.value = sample(t)
            state.done = t >= duration
            return state
        },
        toString: () => "",
    }
}
