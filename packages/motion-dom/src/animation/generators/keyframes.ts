import {
    easeInOut,
    easingDefinitionToFunction,
    EasingFunction,
    isEasingArray,
    MotionGlobalConfig,
    noop,
} from "motion-utils"
import { mix } from "../../utils/mix"
import type { Mixer, MixerFactory } from "../../utils/mix/types"
import { defaultOffset } from "../keyframes/offsets/default"
import { convertOffsetToTimes } from "../keyframes/offsets/time"
import {
    AnimationState,
    AnyResolvedKeyframe,
    KeyframeGenerator,
    ValueAnimationOptions,
} from "../types"

export function defaultEasing(
    values: any[],
    easing?: EasingFunction
): EasingFunction[] {
    return values.map(() => easing || easeInOut).splice(0, values.length - 1)
}

export function keyframes<T extends AnyResolvedKeyframe>(
    options: ValueAnimationOptions<T>
): KeyframeGenerator<T> {
    return createKeyframes<T>(options, mix)
}

/**
 * Followers give us exactly two numbers. Supplying just a numeric mixer
 * keeps the CSS mixers out of their bundle.
 */
export function createKeyframes<T extends AnyResolvedKeyframe>(
    {
        duration = 300,
        keyframes: values,
        times,
        ease = "easeInOut",
        mixer: transitionMixer,
    }: ValueAnimationOptions<T>,
    createMixer: MixerFactory<T>
): KeyframeGenerator<T> {
    /**
     * Easing functions can be externally defined as strings. Here we convert them
     * into actual functions.
     */
    const easing = isEasingArray(ease)
        ? ease.map(easingDefinitionToFunction)
        : easingDefinitionToFunction(ease) || easeInOut

    /**
     * This is the Iterator-spec return value. We ensure it's mutable rather than using a generator
     * to reduce GC during animation.
     */
    const state: AnimationState<T> = {
        done: false,
        value: values[0],
    }

    /**
     * Only use the provided offsets if they're the correct length
     * TODO Maybe we should warn here if there's a length mismatch
     */
    const offsets = convertOffsetToTimes(
        times && times.length === values.length ? times : defaultOffset(values),
        duration
    )

    const last = values.length - 2

    /**
     * A pair that holds isn't mixed, so its value keeps its format.
     */
    const isHeld = last < 0 || (!last && values[0] === values[1])

    /**
     * A custom mixer only blends values that aren't numbers. Numbers blend as
     * usual, as they do in springs, and so do the progress animations behind
     * layout and path animations, which take the same transition.
     */
    const customMixer =
        typeof values[0] === "number" ? undefined : transitionMixer

    /**
     * Each is made when its keyframes are first reached, as many values in a
     * sequence hold for most of it.
     */
    const mixers: Mixer<T>[] = []
    let from: number
    let to: number
    let mixer: Mixer<T>
    let easeSegment: EasingFunction

    const setSegment = (t: number) => {
        let i = 0
        /**
         * A zero-duration animation that repeats forever has no progress to
         * read, so t is NaN. That's never before an offset, and so ends on
         * the final keyframe.
         */
        while (i < last && !(t < offsets[i + 1])) i++

        const origin = values[i]
        const target = values[i + 1]
        from = offsets[i]
        to = offsets[i + 1]
        mixer = mixers[i] ||=
            (customMixer?.(origin, target) as Mixer<T>) ||
            (MotionGlobalConfig.mix || createMixer)(origin, target)

        /**
         * Between two keyframes that are the same there's nothing to ease.
         */
        easeSegment =
            origin === target && !customMixer
                ? noop
                : Array.isArray(easing)
                ? easing[i] || noop
                : easing
    }

    return {
        calculatedDuration: duration,
        next: (t: number) => {
            if (!isHeld) {
                if (!(t >= from && t < to)) setSegment(t)

                state.value = mixer(
                    easeSegment(
                        t < to ? (t <= from ? 0 : (t - from) / (to - from)) : 1
                    )
                )
            }

            state.done = t >= duration
            return state
        },
    }
}
