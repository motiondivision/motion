import { applyGeneratorOptions } from "../../generators/apply"
import type { ValueAnimationOptions } from "../types"
import { inspectAnimation } from "./inspect"
import { startWaapiAnimation, type WaapiTiming } from "./start"
import { setStyle } from "./style"
import { NativeAnimationWrapper, type WaapiItem } from "./wrapper"

export interface NativeAnimationOptions
    extends Omit<ValueAnimationOptions, "keyframes"> {
    element: Element
    /** camelCase CSS property or CSS variable. */
    name: string
    /** Keyframes, or one value to animate to from the current one. */
    keyframes: any
    pseudoElement?: string
    /** The value to commit when the animation ends, if not the last keyframe. */
    finalKeyframe?: any
}

/**
 * WAAPI animations of one value each, played together. Times are in
 * milliseconds. When one finishes, its end value is written to the
 * element's style and its WAAPI animation is cancelled, so nothing keeps
 * filling.
 */
export class WaapiAnimation<T = any> extends NativeAnimationWrapper<T> {
    constructor(options: NativeAnimationOptions | NativeAnimationOptions[]) {
        super()
        for (const valueOptions of ([] as NativeAnimationOptions[]).concat(
            options
        )) {
            const { element, name, keyframes, pseudoElement, autoplay } =
                valueOptions
            const keyframes_ = Array.isArray(keyframes)
                ? keyframes
                : [keyframes]
            const animation_ = startWaapiAnimation(
                element,
                name,
                keyframes_,
                applyGeneratorOptions(valueOptions as any) as WaapiTiming,
                pseudoElement
            )
            autoplay === false && animation_.pause()
            this.items_.push({ animation_, options_: valueOptions, keyframes_ })
        }
        this.listen_()
        process.env.NODE_ENV !== "production" && inspectAnimation(this, options)
    }

    commit_({ animation_, options_, keyframes_ }: WaapiItem) {
        const {
            element,
            name,
            pseudoElement,
            repeat,
            repeatType,
            finalKeyframe,
            motionValue,
            onComplete,
        }: NativeAnimationOptions = options_
        const k = keyframes_!

        /**
         * Played backwards, or forwards through an even number of
         * alternating iterations, the animation ends on its first keyframe.
         * With a single keyframe that's the value it started from, which
         * the element shows once the animation is cancelled.
         */
        const first = k.length > 1 ? k[0] : undefined
        const final =
            animation_.playbackRate < 0
                ? first
                : finalKeyframe ??
                  (repeatType && repeatType !== "loop" && repeat! % 2
                      ? first
                      : k[k.length - 1])

        if (final !== undefined) {
            /**
             * Commit before cancelling, in the same task, so no frame shows
             * the value without the animation's fill (Firefox #3552).
             */
            pseudoElement || setStyle(element, name, final)
            motionValue?.set(final)
        }
        /**
         * Pseudo-elements have no inline style to commit to, so their
         * animations keep filling.
         */
        pseudoElement || animation_.cancel()
        onComplete?.()
    }
}
