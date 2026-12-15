import { startValueAnimation } from "./multi-value"
import type {
    AnimationPlaybackControlsWithThen,
    AnyResolvedKeyframe,
    UnresolvedValueKeyframe,
    ValueAnimationTransition,
} from "../types"
import { motionValue as createMotionValue, MotionValue } from "../../value"
import { isMotionValue } from "../../value/utils/is-motion-value"
import { supportPlayback } from "../playback"

export function animateSingleValue<V extends AnyResolvedKeyframe>(
    value: MotionValue<V> | V,
    keyframes: V | UnresolvedValueKeyframe<V>[],
    options?: ValueAnimationTransition
): AnimationPlaybackControlsWithThen {
    supportPlayback()
    const motionValue = isMotionValue(value) ? value : createMotionValue(value)

    motionValue.run(
        startValueAnimation(undefined, "", motionValue, keyframes, options)
    )

    return motionValue.animation as AnimationPlaybackControlsWithThen
}
