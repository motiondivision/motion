import type { AnyResolvedKeyframe, ValueTransition } from "../types"
import type { UnresolvedKeyframes } from "../keyframes/KeyframesResolver"
import type { MotionValue, StartAnimation } from "../../value"
import type { AnimationElement } from "../keyframes/types"
import { MultiValueRef, startValueAnimation } from "../animate/multi-value"

/**
 * Aim an animation of a value with resting points, from snap() or
 * paginate(), at the resting point nearest its target. Inertia, like a
 * drag's release, keeps its own physics and lands on one.
 */
function aimFor(
    value: MotionValue<any>,
    destination: (v: number) => number,
    target: any,
    transition: any
): [any, any] {
    const { type, modifyTarget } = transition
    if (type === "inertia" || type === "decay") {
        /**
         * Inertia from rest, where the value already is, doesn't run,
         * so modifyTarget wouldn't aim it. Aim for where it rests.
         */
        if (!(transition.velocity ?? value.getVelocity())) {
            destination(value.get())
        }
        return [
            target,
            {
                ...transition,
                modifyTarget: (v: number) =>
                    destination(modifyTarget ? modifyTarget(v) : v),
            },
        ]
    }

    if (Array.isArray(target)) {
        const keyframes = [...target]
        keyframes[keyframes.length - 1] = destination(
            keyframes[keyframes.length - 1]
        )
        return [keyframes, transition]
    }

    return [destination(target), transition]
}

/**
 * Animate one value on a clock of its own.
 */
export const animateMotionValue =
    <V extends AnyResolvedKeyframe>(
        name: string,
        value: MotionValue<V>,
        target: V | UnresolvedKeyframes<V>,
        transition: ValueTransition & { elapsed?: number } = {},
        element?: AnimationElement,
        isHandoff?: boolean
    ): StartAnimation =>
    (onComplete) => {
        const { destination } = value
        if (destination) {
            ;[target, transition] = aimFor(value, destination, target, transition)
        }

        const ref: MultiValueRef = {}
        const animation = startValueAnimation(
            ref,
            name,
            value,
            target,
            transition,
            element,
            false,
            isHandoff
        )(onComplete)
        ref.animation?.start()
        return animation
    }
