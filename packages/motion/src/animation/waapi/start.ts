import { mapEasingToNativeEasing } from "../../easing/native"
import type { Easing, RepeatType } from "../types"

export interface WaapiTiming {
    /** Milliseconds. */
    delay?: number
    /** Milliseconds. */
    duration?: number
    ease?: Easing | Easing[]
    times?: number[]
    repeat?: number
    repeatType?: RepeatType
}

/**
 * Starts one WAAPI animation of `name` (a camelCase CSS property or a CSS
 * variable). Easing arrays become per-keyframe easings. The animation fills
 * both ways while it exists; callers commit the end state and cancel it.
 */
export const startWaapiAnimation = (
    element: Element,
    name: string,
    keyframes: any[],
    {
        delay = 0,
        duration = 300,
        repeat = 0,
        repeatType = "loop",
        ease = "easeOut",
        times,
    }: WaapiTiming = {},
    pseudoElement?: string
): Animation => {
    const frames: PropertyIndexedKeyframes = {
        [name]: keyframes,
        offset: times,
    }
    let easing = mapEasingToNativeEasing(ease, duration)
    if (Array.isArray(easing)) {
        frames.easing = easing
        easing = "linear"
    }
    return element.animate(frames, {
        /**
         * Delays count back from the start: no delay is -0.
         */
        delay: -(0 - delay),
        duration,
        easing,
        fill: "both",
        iterations: repeat + 1,
        direction: repeatType === "loop" ? "normal" : "alternate",
        pseudoElement,
    })
}
