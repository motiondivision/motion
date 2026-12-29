import {
    AnimationPlaybackControlsWithThen,
    AnimationScope,
    MultiValueRef,
    motionValue,
    spring,
} from "motion-dom"
import { createAnimationsFromSequence } from "../sequence/create"
import {
    AnimationSequence,
    SequenceInfo,
    SequenceOptions,
} from "../sequence/types"
import { animateSubject } from "./subject"

function resolveCallbacks(sequence: AnimationSequence): AnimationSequence {
    return sequence.map((segment) => {
        if (typeof segment === "string") return segment
        if ("sequence" in segment) {
            return { ...segment, sequence: resolveCallbacks(segment.sequence) }
        }
        if (Array.isArray(segment) && typeof segment[0] === "function") {
            const callback = segment[0] as (value: any) => void
            const mv = motionValue(0)
            mv.on("change", callback)

            if (segment.length === 1) {
                return [mv, [0, 1]] as any
            } else if (segment.length === 2) {
                return [mv, [0, 1], segment[1]] as any
            } else {
                return [mv, segment[1], segment[2]] as any
            }
        }
        return segment
    }) as AnimationSequence
}

export function animateSequence(
    sequence: AnimationSequence,
    options?: SequenceOptions,
    scope?: AnimationScope,
    info?: SequenceInfo
) {
    const animations: AnimationPlaybackControlsWithThen[] = []

    const animationDefinitions = createAnimationsFromSequence(
        resolveCallbacks(sequence),
        options,
        scope,
        { spring },
        info
    )

    /**
     * Transitions are made per value, but reduceMotion is read from the
     * top level. animate() resolves it into options, and the default
     * transition covers timelines made directly.
     */
    const reduceMotion =
        options?.reduceMotion ??
        (options?.defaultTransition as SequenceOptions)?.reduceMotion

    /**
     * The whole sequence plays on one shared animation.
     */
    const ref: MultiValueRef = {}
    animationDefinitions.forEach(({ keyframes, transition }, subject) => {
        animations.push(
            ...animateSubject(
                subject,
                keyframes,
                {
                    ...transition,
                    reduceMotion,
                },
                undefined,
                ref
            )
        )
    })
    ref.animation?.start()

    return animations
}
