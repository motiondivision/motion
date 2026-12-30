import { motionValue } from "../../value"
import { resolveVariant } from "./resolve-dynamic-variants"
import type { AnimationDefinition } from "../../node/types"
import type { VisualElement } from "../VisualElement"

/**
 * Set an element's values to a target, with no animation. Creates the
 * MotionValues that don't exist. Keyframes set their last value.
 */
export function setTarget(
    visualElement: VisualElement,
    definition: AnimationDefinition
) {
    const { transitionEnd, transition, ...target } =
        resolveVariant(visualElement, definition) || {}

    Object.assign(target, transitionEnd)

    for (const key in target) {
        const keyframes = target[key as keyof typeof target] as any
        const value = Array.isArray(keyframes)
            ? keyframes[keyframes.length - 1] || 0
            : keyframes

        visualElement.hasValue(key)
            ? visualElement.getValue(key)!.set(value)
            : visualElement.addValue(key, motionValue(value))
    }
}
