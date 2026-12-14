import { invariant } from "../../utils/errors"
import {
    type ElementOrSelector,
    resolveElements,
} from "../../utils/resolve-elements"
import { getValueTransition } from "../transition"
import type {
    AnimationOptions,
    DOMKeyframesDefinition,
    ValueAnimationWithDynamicDelay,
} from "../types"
import type { NativeAnimationOptions } from "../waapi/native"
import { resolveMiniKeyframes, type Scope, startMiniAnimations } from "./start"

export { animateSequence } from "./sequence"

/**
 * Animates styles of elements with WAAPI only. Durations are in seconds.
 */
export const animateMini = (
    elementOrSelector: ElementOrSelector,
    keyframes: DOMKeyframesDefinition,
    options: AnimationOptions = {},
    scope?: Scope
) => {
    const elements = resolveElements(elementOrSelector, scope)
    const total = elements.length
    if (process.env.NODE_ENV !== "production") {
        invariant(
            elementOrSelector != null,
            "You're trying to perform an animation on null. Ensure that selectors are correctly finding elements and refs are correctly hydrated",
            "animate-null"
        )
        invariant(!!total, "No valid elements provided", "no-valid-elements")
    }

    const pending: NativeAnimationOptions[] = []
    for (let i = 0; i < total; i++) {
        const element = elements[i]
        for (const name in keyframes) {
            const transition: ValueAnimationWithDynamicDelay =
                getValueTransition(options, name) || {}
            const { duration, delay = 0 } = transition
            if (process.env.NODE_ENV !== "production") {
                invariant(
                    typeof transition.type !== "string",
                    `Mini animate() doesn't support "type" as a string`,
                    "mini-spring"
                )
            }
            pending.push({
                ...transition,
                element,
                name,
                keyframes: resolveMiniKeyframes(
                    element,
                    name,
                    keyframes[name as keyof DOMKeyframesDefinition]
                ),
                duration: duration && duration * 1000,
                delay:
                    (typeof delay === "function" ? delay(i, total) : delay) *
                    1000,
            })
        }
    }
    return startMiniAnimations(pending)
}
