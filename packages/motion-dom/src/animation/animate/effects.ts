import { invariant, removeItem } from "motion-utils"
import { AnimateEffect } from "../../effects/utils/create-effect"
import { frame } from "../../frameloop"
import type { MotionNode } from "../../node/MotionNode"
import { positionalKeys } from "../../render/utils/keys-position"
import { transformProps } from "../../render/utils/keys-transform"
import { markRepaint } from "../waapi/transforms/groups"
import { acceleratedValues } from "../waapi/utils/accelerated-values"
import { MotionValue } from "../../value"
import { supportPlayback } from "../playback"
import { MultiValueRef, startValueAnimation } from "./multi-value"
export type { MultiValueRef }
import { AnimationElement } from "../keyframes/types"
import { batchResolve } from "../keyframes/KeyframesResolver"
import {
    AnimationPlaybackControlsWithThen,
    AnyResolvedKeyframe,
    UnresolvedValueKeyframe,
    ValueTransition,
} from "../types"

/**
 * Effects registered via `animate.addEffect()`, most recent first.
 */
const effects: AnimateEffect<any>[] = []

export function addEffect(effect: AnimateEffect<any>): void {
    process.env.NODE_ENV !== "production" &&
        invariant(
            typeof effect.test === "function" &&
                typeof effect.read === "function",
            "Effects passed to animate.addEffect() need test() and read().",
            "effect-missing-test"
        )

    removeEffect(effect)
    effects.unshift(effect)
}

export function removeEffect(effect: AnimateEffect<any>): void {
    removeItem(effects, effect)
}

export function findEffect(subject: unknown): AnimateEffect | undefined {
    return effects.find((effect) => effect.test(subject))
}

export interface EffectKeyframes {
    [key: string]:
        | UnresolvedValueKeyframe
        | UnresolvedValueKeyframe[]
        | Record<string, unknown>
        | undefined
    transition?: Record<string, unknown>
    transitionEnd?: Record<string, AnyResolvedKeyframe>
}

/**
 * Effect subjects can expose any key, so per-key transition overrides
 * are keyed by arbitrary strings.
 */
export type EffectTransition = ValueTransition & {
    reduceMotion?: boolean
    skipAnimations?: boolean
} & Record<string, unknown>

/**
 * Animate each key in `keyframes` on the motion value `getValue` returns
 * for it. `element` is what the keyframe resolver uses to read, render
 * and measure the subject when the effect defers resolution to it.
 */
export function animateValues(
    getValue: (key: string) => MotionValue,
    keyframes: EffectKeyframes,
    transition: EffectTransition = {},
    element?: AnimationElement,
    /**
     * The animation values share. Passed by a caller animating many subjects
     * in one call, which then starts it. Otherwise one is made and
     * started for these values.
     */
    animationRef?: MultiValueRef
): AnimationPlaybackControlsWithThen[] {
    supportPlayback()
    const animations: AnimationPlaybackControlsWithThen[] = []
    const { velocity, path } = transition
    const ref: MultiValueRef = animationRef || {}
    const reduceMotion = transition.reduceMotion ?? element?.shouldReduceMotion

    /**
     * Only elements have x/y to move along a path. path claims them by
     * deleting them, so hand it a copy.
     */
    if (path?.animateValues && element) {
        keyframes = { ...keyframes }
        path.animateValues(getValue, keyframes, transition, 0, animations)
    }

    /**
     * Whether it moves a transform, which its other compositor values
     * then share a WAAPI animation with.
     */
    let composes = false

    const isHTML = element?.current instanceof HTMLElement
    if (isHTML) {
        for (const key in keyframes) composes ||= transformProps.has(key)
    }

    /**
     * Values that resolve now pool on WAAPI together, as those resolved
     * in a frame do.
     */
    batchResolve(() => {
        for (const key in keyframes) {
            if (key === "transition" || key === "transitionEnd") continue

            const target = keyframes[key]
            if (target === undefined) continue

            const value = getValue(key)

            /**
             * If the value is already at the defined target, skip the animation.
             * We still re-assert the value via frame.update to take precedence
             * over any stale transitionEnd callbacks from previous animations.
             */
            const current = value.get()
            if (
                current !== undefined &&
                !value.isAnimating() &&
                !Array.isArray(target) &&
                target === current &&
                !velocity
            ) {
                frame.update(() => value.set(target))
                continue
            }

            value.run(
                startValueAnimation(
                    ref,
                    key,
                    value,
                    target,
                    reduceMotion && positionalKeys.has(key)
                        ? { type: false }
                        : transition,
                    element,
                    composes
                )
            )

            value.animation &&
                animations.push(
                    value.animation as AnimationPlaybackControlsWithThen
                )

            /**
             * A style animating on the main thread repaints the element. It's
             * counted before any transforms first build, so if too many
             * elements repaint, transforms start on the main thread.
             */
            isHTML &&
                !(
                    transformProps.has(key) ||
                    acceleratedValues.has(key) ||
                    key.startsWith("origin") ||
                    key.startsWith("transition")
                ) &&
                markRepaint(element!.current!, value)
        }
    })

    animationRef || ref.animation?.start()

    const { transitionEnd } = keyframes
    if (transitionEnd) {
        const applyTransitionEnd = () =>
            frame.update(() => {
                for (const key in transitionEnd) {
                    getValue(key).set(transitionEnd[key])
                }
            })

        animations.length
            ? Promise.all(animations).then(applyTransitionEnd)
            : applyTransitionEnd()
    }

    return animations
}

/**
 * Animate the keys of a node's subject on the node's values. A value is
 * made the first time its key is animated, starting from the first
 * keyframe or what the node reads from the subject.
 */
export function animateNode(
    node: MotionNode,
    keyframes: EffectKeyframes,
    transition?: EffectTransition,
    element?: AnimationElement,
    animationRef?: MultiValueRef
): AnimationPlaybackControlsWithThen[] {
    return animateValues(
        (key) => {
            let value = node.getValue(key)

            if (!value) {
                const target = keyframes[key] as
                    | UnresolvedValueKeyframe
                    | UnresolvedValueKeyframe[]
                const initial =
                    firstKeyframe(target) ?? node.readValue(key, target)

                process.env.NODE_ENV !== "production" &&
                    invariant(
                        initial !== undefined,
                        `"${key}" can't be read from the animated subject. Provide [from, to] keyframes.`,
                        "effect-unreadable-value"
                    )

                value = node.getValue(key, initial)
            }

            return value
        },
        keyframes,
        transition,
        element,
        animationRef
    )
}

/**
 * Animate the keys of `subject` on the values of the node `effect` keeps
 * for it.
 */
export const animateEffectSubject = <Subject extends object>(
    effect: AnimateEffect<Subject>,
    subject: Subject,
    keyframes: EffectKeyframes,
    transition?: EffectTransition,
    element?: AnimationElement,
    animationRef?: MultiValueRef
) =>
    animateNode(
        effect.node(subject),
        keyframes,
        transition,
        element,
        animationRef
    )

function firstKeyframe(
    target: UnresolvedValueKeyframe | UnresolvedValueKeyframe[] | undefined
) {
    const first = Array.isArray(target) ? target[0] : undefined
    return first === null ? undefined : first
}
