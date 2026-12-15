import type { AnyResolvedKeyframe, ValueTransition } from "../types"
import type { UnresolvedKeyframes } from "../keyframes/KeyframesResolver"
import type { MotionValue, StartAnimation } from "../../value"
import type { AnimationElement } from "../keyframes/types"
import { startValueAnimation } from "../animate/multi-value"
import { getTransformComposition } from "../waapi/transforms/TransformAnimation"

/**
 * Animate one value on a clock of its own.
 */
export const animateMotionValue = <V extends AnyResolvedKeyframe>(
    name: string,
    value: MotionValue<V>,
    target: V | UnresolvedKeyframes<V>,
    transition?: ValueTransition & { elapsed?: number },
    element?: AnimationElement,
    isHandoff?: boolean
): StartAnimation =>
    startValueAnimation(
        undefined,
        name,
        value,
        target,
        transition,
        getTransformComposition,
        element,
        false,
        isHandoff
    )
