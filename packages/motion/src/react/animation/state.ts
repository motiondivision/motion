import type { Transition } from "../../animation/types"
import { transformDefault } from "../../render/read"
import { transformProps } from "../../render/transform-props"
import {
    isAnimationControls,
    isControllingVariants,
    isVariantLabel,
    isVariantNode,
} from "../render/visual-state"
import {
    animateVisualElement,
    getBaseTarget,
    getChildDelay,
    getOut,
    isOrdered,
    resolveVariant,
    sortByPosition,
    type AnimatedElement,
    type AnimateOptions,
    type AnimationState,
    type TypeState,
} from "./animate"

/**
 * Animation states, lowest priority first.
 */
export const stateTypes = [
    "animate",
    "whileInView",
    "whileFocus",
    "whileHover",
    "whileTap",
    "whileDrag",
    "whilePinch",
    "exit",
]

/**
 * The variant labels an element inherits: those of its closest ancestor
 * that sets its own (plus the nearest `initial`), none past
 * `inherit={false}`.
 */
const none: Record<string, any> = {}

const getContext = (ve?: AnimatedElement): Record<string, any> => {
    if (!ve) return none
    const props = ve.getProps()
    if (!isControllingVariants(props)) {
        const context =
            props.inherit === false ? {} : { ...getContext(ve.parent) }
        if (props.initial !== undefined) context.initial = props.initial
        return context
    }
    const context: Record<string, any> = {}
    for (const name of ["initial", ...stateTypes]) {
        const prop = props[name]
        if (isVariantLabel(prop) || prop === false) context[name] = prop
    }
    return context
}

/**
 * The closest ancestor that takes part in variant propagation, if the
 * element inherits from one.
 */
export const getVariantParent = (ve: AnimatedElement) => {
    const props = ve.getProps()
    if (
        !isVariantNode(props) ||
        isControllingVariants(props) ||
        props.inherit === false
    )
        return
    for (let p = ve.parent as AnimatedElement | undefined; p; p = p.parent) {
        const parentProps = p.getProps()
        if (isVariantNode(parentProps)) return p
        if (parentProps.inherit === false) return
    }
}

const isKeyframes = Array.isArray

const shallowEqual = (a: any[], b: any[]) =>
    a.length === b.length && a.every((v, i) => v === b[i])

const didChange = (prev: any, next: any) =>
    typeof next === "string"
        ? next !== prev
        : isKeyframes(next)
        ? !isKeyframes(prev) || !shallowEqual(next, prev)
        : false

const createTypeState = (isActive_ = false): TypeState => ({
    isActive_,
    protected_: {},
    needs_: {},
    prevValues_: {},
})

const createStates = () => {
    const states: Record<string, TypeState> = {}
    for (const type of stateTypes) {
        states[type] = createTypeState(type === "animate")
    }
    return states
}

/**
 * The animation state machine of one element. Each state (`animate`,
 * gestures, `exit`) resolves its definition to values; a value animates
 * to the highest active state that defines it, then `animate`, then its
 * base value. `animateChanges()` animates what changed since the last
 * call; `setActive()` turns a state on or off (for variant children too).
 * A state's `transition.out` is used by its values when it ends, and
 * initial's when the element mounts.
 */
export const createAnimationState = (ve: AnimatedElement): AnimationState => {
    let states = createStates()
    let entering: [AnimatedElement, (delay: number) => void][] = []

    /**
     * Whether a value follows its `style` value (it returned there) or an
     * animation state controls it.
     */
    const setLive = (key: string, isLive: boolean) => {
        const value: any = ve.getValue(key)
        if (value) value.liveStyle_ = isLive
    }

    const animate = (animations: [any, AnimateOptions][], delay?: number) =>
        Promise.all(
            animations.map(([definition, options]) =>
                animateVisualElement(ve, definition, { ...options, delay })
            )
        )

    let started: boolean

    /**
     * While `exit` is active, the latest animation that started (or the
     * exit itself) is the one the exit waits for: an interrupted animation
     * never finishes.
     */
    const animateChanges = (changedType?: string): Promise<any> => {
        started = false
        const promise = changes(changedType)
        if (states.exit.isActive_ && (started || changedType === "exit")) {
            state.exit_ = promise
            promise.then(() => state.exit_ === promise && state.exitDone_?.())
        }
        return promise
    }

    const changes = (changedType?: string): Promise<any> => {
        const props = ve.getProps()
        const context = props.inherit === false ? none : getContext(ve.parent)
        const parent = getVariantParent(ve)
        const isInitial = state.isInitial_
        /**
         * A child mounted after its variant parent animated runs its own
         * mount animation, staggered with the children mounting with it.
         */
        const isLate = isInitial && parent?.animationState?.isInitial_ === false
        const animations: [any, AnimateOptions][] = []
        const removed = new Set<string>()
        let encountered: Record<string, any> = {}
        let removedIndex = -1
        let out: Transition | undefined
        let handledRemoved = false
        let inheritedLabel: any

        for (let i = stateTypes.length - 1; i >= 0; i--) {
            const type = stateTypes[i]
            const typeState = states[type]
            const own = props[type]
            const prop = own !== undefined ? own : context[type]
            const propIsVariant = isVariantLabel(prop)
            const activeDelta =
                type === changedType ? typeState.isActive_ : null
            // A state without a target (whileDrag on drag end) removes nothing
            if (activeDelta === false && (prop || typeState.prevProp_)) {
                removedIndex = i
                out = typeState.out_
            }
            let isInherited =
                prop === context[type] && prop !== own && propIsVariant
            if (isInherited && isLate) {
                isInherited = false
                inheritedLabel = true
            }
            // Shared until a key is added (encountered is never mutated)
            typeState.protected_ = encountered

            if (
                (!typeState.isActive_ && activeDelta === null) ||
                (!prop && !typeState.prevProp_) ||
                isAnimationControls(prop) ||
                typeof prop === "boolean"
            ) {
                continue
            }
            const isProtected = (typeState.protected_ = { ...encountered })

            const variantDidChange = didChange(typeState.prevProp_, prop)
            let shouldAnimate =
                variantDidChange ||
                (type === changedType &&
                    typeState.isActive_ &&
                    !isInherited &&
                    propIsVariant) ||
                (i < removedIndex && propIsVariant)

            const definitions = isKeyframes(prop) ? prop : [prop]
            let resolved: Record<string, any> = {}
            if (activeDelta !== false) {
                typeState.out_ = undefined
                for (let d = 0; d < definitions.length; d++) {
                    const target = resolveVariant(
                        ve,
                        definitions[d],
                        type === "exit" ? ve.presenceContext?.custom : undefined
                    )
                    if (!target) continue
                    const { transition, transitionEnd, ...values } = target
                    resolved = { ...resolved, ...values, ...transitionEnd }
                    typeState.out_ = getOut(transition) || typeState.out_
                }
            }

            const prev = typeState.prevValues_
            const markToAnimate = (key: string) => {
                shouldAnimate = true
                if (removed.has(key)) {
                    handledRemoved = true
                    removed.delete(key)
                }
                typeState.needs_[key] = true
                setLive(key, false)
            }

            const check = (key: string) => {
                if (key in encountered) return
                const next = resolved[key]
                const last = prev[key]
                const changed =
                    isKeyframes(next) && isKeyframes(last)
                        ? !shallowEqual(next, last) || variantDidChange
                        : next !== last
                if (changed) {
                    next != null ? markToAnimate(key) : removed.add(key)
                } else if (next !== undefined && removed.has(key)) {
                    markToAnimate(key)
                } else {
                    isProtected[key] = true
                }
            }
            for (const key in prev) check(key)
            for (const key in resolved) key in prev || check(key)

            typeState.prevProp_ = prop
            typeState.prevValues_ = resolved
            if (typeState.isActive_)
                encountered = { ...encountered, ...resolved }
            if (isInitial && ve.blockInitialAnimation) shouldAnimate = false

            if (
                shouldAnimate &&
                (!(isInherited && variantDidChange) || handledRemoved)
            ) {
                for (const definition of definitions) {
                    animations.push([definition, { type }])
                }
            }
        }

        if (removed.size) {
            const fallback: Record<string, any> = {}
            removed.forEach((key) => {
                setLive(key, true)
                const target = getBaseTarget(ve, key)
                /**
                 * With no base value, a transform returns to its default.
                 */
                if (target !== undefined || transformProps.has(key)) {
                    fallback[key] = target ?? transformDefault(key)
                } else {
                    /**
                     * With nothing to return to, it stops where it is, and
                     * returns there from now on.
                     */
                    const value = ve.getValue(key)
                    if (value) {
                        value.stop()
                        ve.setBaseTarget(key, value.get())
                        ;(ve as any).initialKeys_?.delete(key)
                    }
                }
            })
            animations.push([fallback, {}])
        }

        let shouldAnimate = animations.length > 0
        if (
            isInitial &&
            !isLate &&
            (props.initial === false || props.initial === props.animate)
        ) {
            /**
             * Made after mounting (features loaded late), it animates
             * from what it rendered to an `animate` that changed since.
             */
            const target = states.animate.prevValues_
            shouldAnimate =
                shouldAnimate &&
                !!(ve as any).late_ &&
                Object.keys(target).some(
                    (key) => target[key] !== ve.latestValues[key]
                )
        }
        state.isInitial_ = false
        if (!shouldAnimate) return Promise.resolve()

        started = true
        for (const [, options] of animations) {
            if (out) options.transitionOverride = out
            if (isInitial) options.mount_ = true
        }

        if (inheritedLabel) {
            return new Promise<any>((resolve) =>
                parent!.animationState!.enter_(ve, (delay) =>
                    animate(animations, delay).then(resolve)
                )
            )
        }
        return animate(animations)
    }

    const state: AnimationState = {
        isInitial_: true,
        animateChanges,
        getState: () => states,
        setActive: (type, isActive) => {
            if (states[type].isActive_ === isActive) return Promise.resolve()
            ve.variantChildren_?.forEach((child) =>
                child.animationState?.setActive(type, isActive)
            )
            states[type].isActive_ = isActive
            type === "exit" && !isActive && (state.exit_ = undefined)
            const animation = animateChanges(type)
            for (const key in states) states[key].protected_ = {}
            return animation
        },
        reset: () => {
            states = createStates()
            state.isInitial_ = true
        },
        enter_: (child, start) => {
            entering.push([child, start]) === 1 &&
                queueMicrotask(() => {
                    const batch = entering
                    entering = []
                    const { animate: label } = getContext(ve.parent)
                    const own = ve.getProps().animate
                    const definition = isVariantLabel(own) ? own : label
                    const transition =
                        resolveVariant(
                            ve,
                            isKeyframes(definition) ? definition[0] : definition
                        )?.transition || ve.getProps().transition
                    if (isOrdered(transition)) {
                        const order = sortByPosition(batch.map(([c]) => c))
                        batch.sort(
                            (a, b) => order.indexOf(a[0]) - order.indexOf(b[0])
                        )
                    }
                    batch.forEach(([, startChild], i) =>
                        startChild(getChildDelay(transition, i, batch.length))
                    )
                })
        },
    }
    return state
}
