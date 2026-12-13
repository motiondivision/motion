import type { Easing, EasingFunction } from "../animation/types"
import { invariant } from "../utils/errors"
import { cubicBezier } from "./cubic-bezier"
import { isBezierDefinition } from "./utils"
import {
    anticipate,
    backIn,
    backInOut,
    backOut,
    circIn,
    circInOut,
    circOut,
    easeIn,
    easeInOut,
    easeOut,
    linear,
} from "./named"

const easingLookup: { [name: string]: EasingFunction } = {
    linear,
    easeIn,
    easeInOut,
    easeOut,
    circIn,
    circInOut,
    circOut,
    backIn,
    backInOut,
    backOut,
    anticipate,
    "ease-in": easeIn,
    "ease-out": easeOut,
    "ease-in-out": easeInOut,
}

/**
 * A named easing, a cubic bezier array or an easing function -> an easing
 * function.
 */
export const easingDefinitionToFunction = (
    definition: Easing
): EasingFunction => {
    if (isBezierDefinition(definition)) {
        if (process.env.NODE_ENV !== "production") {
            invariant(
                definition.length === 4,
                "Cubic bezier arrays must contain four numerical values.",
                "cubic-bezier-length"
            )
        }
        return cubicBezier(...(definition as [number, number, number, number]))
    }
    if (typeof definition === "string") {
        if (process.env.NODE_ENV !== "production") {
            invariant(
                easingLookup[definition] !== undefined,
                `Invalid easing type '${definition}'`,
                "invalid-easing-type"
            )
        }
        return easingLookup[definition]
    }
    return definition
}
