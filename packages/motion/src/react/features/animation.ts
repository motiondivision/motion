import { animateMotionValue } from "../../animation/animate-motion-value"
import type { VisualElement } from "../../render/VisualElement"
import { resolveVariantFromProps } from "../render/visual-state"
import { anyProp, MotionFeatureDefinition, noFeature } from "./definitions"

/**
 * Resolves `animate` (a target, or variant labels merged in order) to one
 * target object.
 */
const resolveTarget = (props: any) => {
    const { animate } = props
    if (!animate || typeof animate.start === "function") return
    const list = Array.isArray(animate) ? animate : [animate]
    let target: any
    for (let i = 0; i < list.length; i++) {
        const resolved = resolveVariantFromProps(props, list[i])
        if (resolved && typeof resolved === "object") {
            target = { ...target, ...resolved }
        }
    }
    return target
}

/**
 * Animates the values of `animate` that changed since the last call (on
 * the first call: that differ from the values rendered at mount), and
 * values no longer in `animate` back to their base values.
 */
const AnimationFeature = (ve: VisualElement) => {
    const previous: Record<string, any> = {}
    ve.animationState = {
        animateChanges: () => {
            const props = ve.getProps()
            const target = resolveTarget(props) || {}
            const {
                transition = props.transition,
                transitionEnd,
                ...values
            } = target
            const started: Promise<void>[] = []
            /**
             * Values no longer targeted return to their base value.
             */
            for (const key in previous) {
                key in values ||
                    (values[key] = ve.getBaseTarget(key) ?? previous[key])
            }
            for (const key in values) {
                const to = values[key]
                const last = Array.isArray(to) ? to[to.length - 1] : to
                const from =
                    key in previous ? previous[key] : ve.latestValues[key]
                key in target ? (previous[key] = last) : delete previous[key]
                if (from === last && !Array.isArray(to)) continue
                const value = ve.getValue(key, ve.readValue(key) ?? null)!
                started.push(
                    value.start(
                        animateMotionValue(key, value, to, transition, ve)
                    )
                )
            }
            if (!started.length) return
            const definition = props.animate
            props.onAnimationStart?.(definition)
            Promise.all(started).then(() => {
                for (const key in transitionEnd) {
                    ve.getValue(key, transitionEnd[key])!.set(
                        transitionEnd[key]
                    )
                }
                ve.getProps().onAnimationComplete?.(definition)
            })
        },
    }
    return {
        unmount: () => {
            ve.animationState = undefined
        },
    }
}

/**
 * The `animate` prop, with variant labels. A minimal version that the
 * full animation state machine replaces.
 */
export const animation: MotionFeatureDefinition = {
    isEnabled: /* @__PURE__ */ anyProp(
        "animate variants exit whileHover whileTap whileFocus whileDrag whileInView whilePinch"
    ),
    Feature: AnimationFeature,
}

export const exit: MotionFeatureDefinition = {
    isEnabled: /* @__PURE__ */ anyProp("exit"),
    Feature: noFeature,
}
