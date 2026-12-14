import { animateTarget } from "../../animation/animate/target"
import { getValueTransition } from "../../animation/transition"
import type { Transition } from "../../animation/types"
import { frame } from "../../frame"
import { transformProps } from "../../render/transform-props"
import type { VisualElement } from "../../render/VisualElement"
import { warnOnce } from "../../utils/errors"
import { prefersReducedMotion } from "../hooks/use-reduced-motion"
import { isVariantLabel, resolveVariantFromProps } from "../render/visual-state"
import type { MotionInstance } from "../motion/use-visual-element"
import { optimizedAppearDataAttribute } from "./optimized-appear"

/**
 * How one definition animates: the state it animates for (whose protected
 * keys it respects), a delay in seconds added by a parent's
 * orchestration, a transition that replaces the definition's own, and
 * whether it is the element's mount animation (initial's `out`
 * transition applies).
 */
export interface AnimateOptions {
    type?: string
    delay?: number
    transitionOverride?: Transition
    custom?: any
    mount_?: boolean
}

/**
 * The visual elements of motion components, with what the animation
 * feature adds.
 */
export interface AnimatedElement extends VisualElement {
    animationState_?: AnimationState
    variantChildren_?: Set<AnimatedElement>
    instance_?: MotionInstance
}

/**
 * The element's variant children whose components are mounted. One React
 * removed stays in the set until its visual element unmounts, a microtask
 * after the commit, but takes no part in the parent's animations.
 */
export const getVariantChildren = (ve: AnimatedElement) =>
    [...(ve.variantChildren_ || [])].filter(
        (child) => child.instance_!.mounted_
    )

export interface TypeState {
    isActive_: boolean
    protected_: Record<string, true>
    needs_: Record<string, boolean>
    prevValues_: Record<string, any>
    prevProp_?: any
    out_?: Transition
}

export interface AnimationState {
    animateChanges: (changedType?: string) => Promise<any>
    setActive: (type: string, isActive: boolean) => Promise<any>
    getState: () => Record<string, TypeState>
    reset: VoidFunction
    /** Whether the element hasn't run its mount animation yet. */
    isInitial_: boolean
    /** Starts the mount animation of a child mounted later, staggered. */
    enter_: (child: AnimatedElement, start: (delay: number) => void) => void
    /** The animation the active `exit` state waits for. */
    exit_?: Promise<any>
    /** Called when the active `exit` state's animation finishes. */
    exitDone_?: VoidFunction
}

/**
 * Resolves a definition (variant label or dynamic variant) of `ve` to a
 * target, with `custom` (default: the `custom` prop).
 */
export const resolveVariant = (
    ve: VisualElement,
    definition: any,
    custom?: any
) => {
    const current: Record<string, any> = {}
    const velocity: Record<string, any> = {}
    if (typeof definition === "function") {
        ve.values.forEach((value, key) => {
            current[key] = value.get()
            velocity[key] = value.getVelocity()
        })
    }
    return resolveVariantFromProps(
        ve.getProps(),
        definition,
        custom,
        current,
        velocity
    )
}

/**
 * A transition without its `out` key, or undefined if that leaves nothing.
 */
export const withoutOut = (transition?: Transition): Transition | undefined => {
    if (!transition || !("out" in transition)) return transition
    const { out, ...rest } = transition as any
    for (const _ in rest) return rest
}

/**
 * The transition a state's `out` option gives values leaving it: the
 * state's own transition for `true`.
 */
export const getOut = (transition?: any): Transition | undefined => {
    const out = transition?.out
    return out === true ? withoutOut(transition) : out
}

/**
 * The `out` transition of the element's `initial` (own or inherited), for
 * its mount animation.
 */
const getInitialOut = (ve: AnimatedElement) => {
    const { initial } = ve.getProps()
    let definition = initial
    if (definition === undefined) {
        for (let p = ve.parent; p; p = p.parent) {
            if ((definition = p.getProps().initial) !== undefined) break
        }
    }
    if (!definition || typeof definition === "boolean") return
    const list = Array.isArray(definition) ? definition : [definition]
    let out: Transition | undefined
    for (let i = 0; i < list.length; i++) {
        out = getOut(resolveVariant(ve, list[i])?.transition) || out
    }
    return out
}

/**
 * The value `key` returns to when no state targets it: from `initial`
 * (variant labels resolved), then a static `style` value, then the value
 * first read. Undefined when `initial` set it at mount but no longer does.
 */
export const getBaseTarget = (ve: VisualElement, key: string) => {
    const { initial } = ve.getProps()
    if (initial && typeof initial !== "boolean") {
        const list = Array.isArray(initial) ? initial : [initial]
        let found: any
        for (let i = 0; i < list.length; i++) {
            const value = resolveVariant(
                ve,
                list[i],
                ve.presenceContext?.custom
            )?.[key]
            if (value !== undefined) found = value
        }
        if (found !== undefined) {
            return Array.isArray(found) ? found[0] : found
        }
    }
    const target = ve.getBaseTarget(key)
    return (ve as any).initialKeys_?.has(key) &&
        target === (ve as any).baseTarget_[key]
        ? undefined
        : target
}

/**
 * Whether reduced motion applies to the element: `reducedMotion` from
 * `MotionConfig` ("always", or "user" with the device setting on).
 */
const shouldReduceMotion = (ve: VisualElement) => {
    const { reducedMotion } = ve.getProps()
    const reduce =
        reducedMotion === "always" ||
        (reducedMotion === "user" && prefersReducedMotion())
    if (process.env.NODE_ENV !== "production" && reduce) {
        warnOnce(
            false,
            "You have Reduced Motion enabled on your device. Animations may not appear as expected.",
            "reduced-motion-disabled"
        )
    }
    return reduce
}

const isSpring = (type: any) => type === "spring" || typeof type === "function"

/**
 * Whether animating `value` to `target` would change nothing: all
 * keyframes equal the current value (a spring with velocity still moves).
 */
const isNoop = (value: any, target: any, transition: any) => {
    if (
        value.isAnimating() ||
        (transition.velocity && isSpring(transition.type))
    )
        return false
    const current = value.get()
    if (current === undefined) return false
    const list = Array.isArray(target) ? target : [target]
    for (let i = 0; i < list.length; i++) {
        if (list[i] !== current && !(i === 0 && list[i] === null)) return false
    }
    return true
}

/**
 * Animates the element's values to a resolved target. Keys a higher
 * state protects are skipped, as are values already at their target.
 * Transforms are instant under reduced motion, everything with
 * `skipAnimations`. Resolves once every value finished by itself.
 */
export const animateValues = (
    ve: AnimatedElement,
    definition: any,
    { type, delay = 0, transitionOverride, mount_ }: AnimateOptions = {}
): Promise<void> => {
    const { transition: own, transitionEnd, ...target } = definition
    const props = ve.getProps()
    const transition =
        transitionOverride ||
        (mount_ && getInitialOut(ve)) ||
        withoutOut(own) ||
        props.transition
    const typeState = type && ve.animationState_?.getState()[type]
    const reduce = shouldReduceMotion(ve)
    const transitions: Record<string, any> = { path: transition?.path }
    const values: Record<string, any> = {}
    /**
     * Motion values of the `values` prop are animated in place of the
     * element's own (and so aren't rendered unless `style` has them).
     */
    const external = props.values
    const owner: AnimatedElement = external
        ? Object.create(ve, {
              getValue: {
                  value: (key: string, init?: any) =>
                      external[key] || ve.getValue(key, init),
              },
          })
        : ve
    const appearId = props[optimizedAppearDataAttribute]
    const handoff = (window as any).MotionHandoffAnimation

    for (const key in target) {
        const valueTarget = target[key]
        if (valueTarget === undefined) continue
        if (typeState) {
            const isProtected =
                typeState.protected_[key] && typeState.needs_[key] !== true
            typeState.needs_[key] = false
            if (isProtected) continue
        }
        const value = owner.getValue(key, ve.latestValues[key] ?? null)!
        /**
         * A value Motion never set returns to what the element shows now:
         * read it before an instant change (which reads nothing) hides it.
         */
        value.get() === undefined &&
            (ve as any).baseTarget_[key] === undefined &&
            ve.readValue(key)
        let valueTransition: any = {
            delay,
            ...getValueTransition(transition, key),
        }
        if (isNoop(value, valueTarget, valueTransition)) continue

        if (handoff && appearId && !(ve as any).handedOff_) {
            const startTime = handoff(appearId, key, frame)
            if (startTime !== null) valueTransition.startTime = startTime
        }
        if (props.skipAnimations || key === "zIndex") {
            valueTransition = { type: false }
        } else if (reduce && transformProps.has(key)) {
            valueTransition = { type: false, delay: valueTransition.delay }
        }
        /**
         * An instant change after a delay holds the current value during
         * the delay, as a tween too short to see.
         */
        if (valueTransition.type === false && valueTransition.delay) {
            valueTransition = { delay: valueTransition.delay, duration: 1e-9 }
        }
        transitions[key] = valueTransition
        values[key] = valueTarget
    }
    ;(ve as any).handedOff_ = true

    return animateTarget(owner, values, {
        transition: transitions,
        transitionEnd,
    }).finished
}

/**
 * The delay a parent's orchestration gives child `i` of `total`.
 */
export const getChildDelay = (
    transition: any = {},
    i: number,
    total: number
) => {
    const {
        delayChildren = 0,
        staggerChildren = 0,
        staggerDirection = 1,
    } = transition
    return (
        (typeof delayChildren === "function"
            ? delayChildren(i, total)
            : delayChildren) +
        (staggerDirection === 1 ? i : total - 1 - i) * Math.abs(staggerChildren)
    )
}

/**
 * Whether child delays depend on their order.
 */
export const isOrdered = (transition: any = {}) =>
    !!transition.staggerChildren ||
    typeof transition.delayChildren === "function"

/**
 * Elements in document order.
 */
export const sortByPosition = (children: AnimatedElement[]) =>
    children.sort((a: any, b: any) =>
        a.current && b.current
            ? a.current.compareDocumentPosition(b.current) & 2
                ? 1
                : -1
            : 0
    )

/**
 * Tells the element's listeners and its `onAnimationStart` or
 * `onAnimationComplete` prop.
 */
const emit = (ve: AnimatedElement, name: string, definition: any) => {
    ve.notify("Animation" + name, definition)
    ve.getProps()["onAnimation" + name]?.(definition)
}

/**
 * Animates the element to a variant label (and its variant children, with
 * orchestration) or to a target.
 */
const animateVariant = (
    ve: AnimatedElement,
    definition: any,
    options: AnimateOptions
): Promise<any> => {
    const resolved = resolveVariant(
        ve,
        definition,
        options.type === "exit" ? ve.presenceContext?.custom : options.custom
    )
    const transition =
        options.transitionOverride ||
        (options.mount_ && getInitialOut(ve)) ||
        withoutOut(resolved?.transition) ||
        ve.getProps().transition ||
        {}
    const self = (): Promise<any> =>
        resolved ? animateValues(ve, resolved, options) : Promise.resolve()
    const label = isVariantLabel(definition)
    const forChildren = (delay = 0): Promise<any> => {
        const list = getVariantChildren(ve)
        if (!label || !list.length) return Promise.resolve()
        isOrdered(transition) && sortByPosition(list)
        const total = list.length
        return Promise.all(
            list.map((child, i) => {
                emit(child, "Start", definition)
                return animateVariant(child, definition, {
                    ...options,
                    delay: delay + getChildDelay(transition, i, total),
                }).then(() => emit(child, "Complete", definition))
            })
        )
    }
    const { when } = transition as any
    if (when) {
        const [first, last] =
            when === "beforeChildren"
                ? [self, forChildren]
                : [forChildren, self]
        return first().then(() => last())
    }
    return Promise.all([self(), forChildren(options.delay)])
}

/**
 * Animates the element to a definition: a variant label, a list of them,
 * a target or a dynamic variant. Calls `onAnimationStart` and, once
 * everything finished, `onAnimationComplete`, with the definition.
 */
export const animateVisualElement = (
    ve: AnimatedElement,
    definition: any,
    options: AnimateOptions = {}
): Promise<void> => {
    emit(ve, "Start", definition)
    return (
        Array.isArray(definition)
            ? Promise.all(definition.map((d) => animateVariant(ve, d, options)))
            : animateVariant(ve, definition, options)
    ).then(() => emit(ve, "Complete", definition))
}
