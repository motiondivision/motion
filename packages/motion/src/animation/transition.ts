import { transformProps } from "../render/transform-props"
import type { AnyResolvedKeyframe, Transition, ValueTransition } from "./types"

/**
 * The transition for one value: `transition[key]` (merged over the whole
 * transition when it sets `inherit: true`), else `transition.default`, else
 * the transition itself.
 */
export const getValueTransition = (
    transition: Transition | undefined,
    key: string
): ValueTransition | undefined => {
    const valueTransition =
        transition?.[key] ?? transition?.default ?? transition
    if (valueTransition !== transition && valueTransition?.inherit) {
        const { inherit, ...merged }: ValueTransition = {
            ...transition,
            ...valueTransition,
        }
        return merged
    }
    return valueTransition
}

/**
 * A component's transition replaces its parent's (MotionConfig) unless it
 * sets `inherit: true`, which merges it over the parent.
 */
export const resolveTransition = (
    transition: Transition | undefined,
    parent: Transition | undefined
): Transition | undefined =>
    transition?.inherit ? { ...parent, ...transition } : transition

const orchestrationKeys = /* @__PURE__ */ new Set([
    "when",
    "delay",
    "delayChildren",
    "staggerChildren",
    "staggerDirection",
    "repeat",
    "repeatType",
    "repeatDelay",
    "from",
    "elapsed",
])

/**
 * Whether a transition sets anything beyond orchestration (delays, repeats),
 * so the default transition for the value doesn't apply.
 */
export const isTransitionDefined = (transition: ValueTransition = {}) => {
    for (const key in transition) {
        if (!orchestrationKeys.has(key)) return true
    }
    return false
}

const springKeys = ["stiffness", "damping", "mass", "bounce", "visualDuration"]

/**
 * `type` when given; otherwise "spring" if any spring option is set, else
 * undefined (a tween, for example when only `duration` or `ease` is set).
 */
export const inferTransitionType = (transition: ValueTransition) =>
    transition.type ??
    (springKeys.some((key) => transition[key] !== undefined)
        ? "spring"
        : undefined)

/**
 * The transition used when none is given: a snappy spring for transforms
 * (one that doesn't overshoot for scale to 0), 0.8 s for keyframes and a
 * 0.3 s ease-out tween for everything else.
 */
export const getDefaultTransition = (
    key: string,
    { keyframes }: { keyframes: AnyResolvedKeyframe[] }
): ValueTransition =>
    keyframes.length > 2
        ? { type: "keyframes", duration: 0.8 }
        : transformProps.has(key)
        ? key.startsWith("scale")
            ? {
                  type: "spring",
                  stiffness: 550,
                  damping: keyframes[1] === 0 ? 2 * Math.sqrt(550) : 30,
                  restSpeed: 10,
              }
            : { type: "spring", stiffness: 500, damping: 25, restSpeed: 10 }
        : { type: "keyframes", ease: [0.25, 0.1, 0.35, 1], duration: 0.3 }
