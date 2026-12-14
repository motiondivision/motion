import { addToScope, getActiveScope } from "../../scope/current"
import { invariant } from "../../utils/errors"
import { resolveElements } from "../../utils/resolve-elements"
import { isMotionValue, motionValue } from "../../value/index"
import type { Effect } from "../../effects/create"
import type { Animate } from "../types"
import { animateSequence, Timeline } from "./sequence"
import { effects, getOwner } from "./subject"
import { animateTarget } from "./target"

export { AnimateGroup } from "./group"
export { animateTarget } from "./target"
export { getOwner } from "./subject"

const isPlainObject = (v: unknown) =>
    typeof v === "object" && !!v && !Array.isArray(v)

/**
 * Animates elements (or selectors), plain objects, a motion value, or a
 * single value from `subject` to `keyframes`, or plays a sequence. Returns
 * one set of playback controls over everything it started.
 */
const animateAny = (subject: any, keyframes?: any, options: any = {}) => {
    const defaults = (getActiveScope() as any)?.transition
    if (
        Array.isArray(subject) &&
        // An empty array is an empty sequence.
        (!subject.length ||
            subject.some((v) => Array.isArray(v) || v?.sequence))
    ) {
        return animateSequence(
            subject,
            defaults ? { defaultTransition: defaults, ...keyframes } : keyframes
        )
    }
    const transition = { ...defaults, ...options }
    let group: Timeline

    if (
        isMotionValue(subject) ||
        typeof subject === "number" ||
        (typeof subject === "string" && !isPlainObject(keyframes))
    ) {
        const value = isMotionValue(subject) ? subject : motionValue(subject)
        group = new Timeline()
        animateTarget(
            { getValue: () => value },
            { "": keyframes },
            { transition: { "": transition } },
            group
        )
        group.src_ = [value, keyframes, transition]
    } else {
        if (process.env.NODE_ENV !== "production") {
            invariant(
                subject != null,
                "You're trying to perform an animation on null. Ensure that selectors are correctly finding elements and refs are correctly hydrated",
                "animate-null"
            )
        }
        const subjects =
            typeof subject === "string" || "length" in subject
                ? resolveElements(subject)
                : [subject]
        const total = subjects.length
        if (process.env.NODE_ENV !== "production") {
            invariant(
                !!total,
                "No valid elements provided",
                "no-valid-elements"
            )
        }
        const { onComplete, delay, ...rest } = transition
        group = new Timeline({ onComplete })
        for (let i = 0; i < total; i++) {
            rest.delay = typeof delay === "function" ? delay(i, total) : delay
            animateTarget(
                getOwner(subjects[i]),
                keyframes,
                { transition: rest },
                group
            )
        }
        group.src_ = [subject, keyframes, { ...rest, delay }]
    }
    group.childDone_()

    addToScope(() => group.stop())
    return group
}

/**
 * Hybrid `animate()`: values run on WAAPI where they can, otherwise on the
 * frame loop. `animate.addEffect(effect)` adds a renderer for other kinds
 * of subject (it's tried first).
 */
export const animate: Animate & {
    addEffect: (effect: Effect<any>) => void
} = /* @__PURE__ */ Object.assign(animateAny, {
    addEffect: (effect: Effect<any>) => {
        effects.unshift(effect)
    },
})
