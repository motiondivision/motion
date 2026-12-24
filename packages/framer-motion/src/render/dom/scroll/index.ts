import { addToScope, AnimationPlaybackControls, bindToScope } from "motion-dom"
import { noop } from "motion-utils"
import { attachToAnimation } from "./attach-animation"
import { scrollInfo } from "./track"
import { OnScroll, ScrollOptions } from "./types"
import { scrollValues, ScrollValues } from "./values"

/**
 * Scroll position and progress as motion values, to pass to `drive`,
 * styles or `.on("change")`. They clean up by themselves.
 *
 * ```js
 * const { scrollYProgress } = scroll({ target })
 * drive(animate(element, { opacity: [0, 1] }), scrollYProgress)
 * ```
 */
export function scroll(options?: ScrollOptions): ScrollValues
/**
 * Call a function, or link an animation, with scroll progress. Returns
 * a function that stops it.
 */
export function scroll(
    onScroll: OnScroll | AnimationPlaybackControls,
    options?: ScrollOptions
): VoidFunction
export function scroll(
    onScroll?: OnScroll | AnimationPlaybackControls | ScrollOptions,
    options?: ScrollOptions
): VoidFunction | ScrollValues {
    if (
        !onScroll ||
        (typeof onScroll !== "function" && !("attachTimeline" in onScroll))
    ) {
        return scrollValues(onScroll as ScrollOptions)
    }

    const {
        axis = "y",
        source,
        container = document.scrollingElement as Element,
        ...rest
    } = options || {}

    if (!container) return noop as VoidFunction

    const optionsWithDefaults = {
        axis,
        container: source || container,
        ...rest,
    }

    if (typeof onScroll === "function") {
        const callback = bindToScope(onScroll)
        return addToScope(
            scrollInfo(
                (info) => callback(info[axis].progress, info),
                optionsWithDefaults
            )
        )
    }

    return addToScope(
        attachToAnimation(
            onScroll as AnimationPlaybackControls,
            optionsWithDefaults
        )
    )
}
