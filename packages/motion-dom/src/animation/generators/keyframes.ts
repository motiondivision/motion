import {
    easeInOut,
    easingDefinitionToFunction,
    EasingFunction,
    isEasingArray,
    MotionGlobalConfig,
    noop,
} from "motion-utils"
import { interpolate } from "../../utils/interpolate"
import { mix } from "../../utils/mix"
import type { MixerFactory } from "../../utils/mix/types"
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
    return createKeyframes<T>(options, mix, interpolate)
}

/**
 * Followers give us exactly two numbers. Supplying just a numeric mixer
 * keeps the CSS mixers and multi-segment interpolation out of their bundle.
 */
export function createKeyframes<T extends AnyResolvedKeyframe>(
    {
        duration = 300,
        keyframes: keyframeValues,
        times,
        ease = "easeInOut",
        mixer: transitionMixer,
    }: ValueAnimationOptions<T>,
    createMixer: MixerFactory<T>,
    interpolateValues?: typeof interpolate
): KeyframeGenerator<T> {
    /**
     * A mixer only blends values that aren't numbers. Numbers blend as
     * usual, as they do in springs, and so do the progress animations
     * behind layout and path animations, which take the same transition.
     */
    const customMixer =
        typeof keyframeValues[0] === "number" ? undefined : transitionMixer

    /**
     * Easing functions can be externally defined as strings. Here we convert them
     * into actual functions.
     */
    const easingFunctions = isEasingArray(ease)
        ? ease.map(easingDefinitionToFunction)
        : easingDefinitionToFunction(ease) || easeInOut

    /**
     * This is the Iterator-spec return value. We ensure it's mutable rather than using a generator
     * to reduce GC during animation.
     */
    const state: AnimationState<T> = {
        done: false,
        value: keyframeValues[0],
    }

    /**
     * Two keyframes, or keyframes that hold, move once, then hold, as each
     * value of a sequence does, ease and mix only the pair that moves.
     */
    let span = interpolateValues ? -1 : 0
    if (interpolateValues && !customMixer) {
        for (let i = 1; i < keyframeValues.length; i++) {
            if (keyframeValues[i] !== keyframeValues[i - 1]) {
                if (span >= 0) {
                    span = -2
                    break
                }
                span = i - 1
            }
        }
    }

    /**
     * Only use the provided offsets if they're the correct length
     * TODO Maybe we should warn here if there's a length mismatch
     */
    const offsets =
        times && times.length === keyframeValues.length
            ? times
            : defaultOffset(keyframeValues)

    if (span >= 0 || !interpolateValues) {
        const from = offsets[span] * duration
        const to = offsets[span + 1] * duration
        const origin = keyframeValues[span]
        const target = keyframeValues[span + 1]
        const ease = Array.isArray(easingFunctions)
            ? easingFunctions[span] || noop
            : easingFunctions
        const mixer = (MotionGlobalConfig.mix || createMixer)(origin, target)
        const last = keyframeValues.length - 2

        return {
            calculatedDuration: duration,
            next: (t: number) => {
                /**
                 * Held keyframes either side of the move are mixed as
                 * interpolate() mixes them, so colours keep its format.
                 */
                state.value =
                    span && t < from
                        ? mixer(0)
                        : span < last && (t >= to || !duration)
                        ? typeof target === "number"
                            ? target
                            : mixer(1)
                        : mixer(
                              ease(
                                  t >= to || !duration
                                      ? 1
                                      : t <= from
                                      ? 0
                                      : (t - from) / (to - from)
                              )
                          )
                state.done = t >= duration
                return state
            },
        }
    }

    /**
     * Create a times array based on the provided 0-1 offsets
     */
    const absoluteTimes = convertOffsetToTimes(offsets, duration)

    const mapTimeToKeyframe = interpolateValues<T>(
        absoluteTimes,
        keyframeValues,
        {
            ease: Array.isArray(easingFunctions)
                ? easingFunctions
                : defaultEasing(keyframeValues, easingFunctions),
            mixer: customMixer,
        }
    )

    return {
        calculatedDuration: duration,
        next: (t: number) => {
            state.value = mapTimeToKeyframe(t)
            state.done = t >= duration
            return state
        },
    }
}
