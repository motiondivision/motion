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

export function animateSequence(
    sequence: AnimationSequence,
    options?: SequenceOptions,
    scope?: AnimationScope,
    info?: SequenceInfo
) {
    const animations: AnimationPlaybackControlsWithThen[] = []

    /**
     * Pre-process: replace function segments with MotionValue segments,
     * subscribe callbacks immediately
     */
    const processedSequence = sequence.map((segment) => {
        if (Array.isArray(segment) && typeof segment[0] === "function") {
            const [callback, ...rest] = segment as any[]
            const mv = motionValue(0)
            mv.on("change", callback)

            return [mv, ...(rest.length > 1 ? rest : [[0, 1], ...rest])] as any
        }
        return segment
    }) as AnimationSequence

    const animationDefinitions = createAnimationsFromSequence(
        processedSequence,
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
