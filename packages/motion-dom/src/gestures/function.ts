import { isNumericalString, isZeroValueString } from "motion-utils"
import type { EffectKeyframes } from "../animation/animate/effects"
import {
    MultiValueRef,
    startValueAnimation,
} from "../animation/animate/multi-value"
import type { MotionValueAnimation } from "../animation/types"
import { getValueTransition } from "../animation/utils/get-value-transition"
import type { MotionNode } from "../node/MotionNode"
import type { GestureCallback } from "../node/types"
import type { VisualElement } from "../render/VisualElement"
import { variantPriorityOrder } from "../render/utils/variant-props"
import { scopeMotion, type MotionScope } from "../scope"
import { isMotionValue } from "../value/utils/is-motion-value"

interface GestureLayer {
    start(callback: GestureCallback): void
    end(): void
    stop(): void
}

/**
 * A key that function-form gestures animated: the value it returns to
 * when none holds it, and the layers holding it, each with the value it
 * holds, most recent last.
 */
interface HeldKey {
    base: any
    layers: Map<GestureLayer, any>
}

/**
 * Kept for the life of the node, so a gesture that starts while a key
 * is still returning doesn't take a value on its way back as its base.
 */
const heldKeys = new WeakMap<MotionNode, Map<string, HeldKey>>()

const gestureLayers = new WeakMap<
    VisualElement,
    { [type: string]: GestureLayer }
>()

const lastKeyframe = (value: any) =>
    Array.isArray(value) ? value[value.length - 1] : value

/**
 * The value `key` of `node` rests at when no gesture function holds it.
 * A motion component's comes from its animation state, read now so
 * changes to its props are respected: the highest-priority active state
 * that sets it, then its style. Otherwise, the value it had when first
 * animated.
 */
function getRestingValue(node: any, key: string, base: any) {
    const state = node.animationState?.getState()

    for (let i = variantPriorityOrder.length; state && i--; ) {
        const { isActive, prevResolvedValues } = state[variantPriorityOrder[i]]
        const value = isActive ? prevResolvedValues[key] : undefined
        if (value != null) return lastKeyframe(value)
    }

    const fromStyle = node.getBaseTargetFromProps?.(node.props, key)

    return fromStyle !== undefined && !isMotionValue(fromStyle)
        ? fromStyle
        : base
}

/**
 * Run a function-form `while{Gesture}` prop in a scope rooted at the
 * element. Each key it animates is held by this layer until the gesture
 * ends, when it returns to the value of the layer below, or its resting
 * value if none is left.
 */
function createGestureLayer(visualElement: VisualElement): GestureLayer {
    let scope: MotionScope | undefined

    /**
     * The keys this layer holds, and those it's returning.
     */
    let held: [MotionNode, string][] = []
    let returning: [MotionNode, string, MotionValueAnimation?][] = []

    const hold = (node: MotionNode, key: string, target: any) => {
        let keys = heldKeys.get(node)
        keys || heldKeys.set(node, (keys = new Map()))

        let heldKey = keys.get(key)
        if (!heldKey) {
            let base = node.getValue(key)?.get() ?? node.readValue(key, target)

            /**
             * Read from the DOM, "1" or "0px" is animated to as a number.
             */
            if (
                typeof base === "string" &&
                (isNumericalString(base) || isZeroValueString(base))
            ) {
                base = parseFloat(base)
            }

            keys.set(key, (heldKey = { base, layers: new Map() }))
        }

        heldKey.layers.delete(layer) || held.push([node, key])
        heldKey.layers.set(layer, target)
    }

    const onAnimate = (node: MotionNode, keyframes: EffectKeyframes) => {
        for (const key in keyframes) {
            if (key === "transition" || key === "transitionEnd") continue

            const target =
                keyframes.transitionEnd?.[key] ?? lastKeyframe(keyframes[key])
            target !== undefined && hold(node, key, target)
        }
    }

    /**
     * Stop the values still returning, optionally holding them where
     * they stopped.
     */
    const stopReturns = (rehold?: boolean) => {
        for (const [node, key, animation] of returning) {
            const value = node.getValue(key)
            if (animation && value?.animation === animation) {
                value.stop()
                rehold && hold(node, key, value.get())
            }
        }
        returning = []
    }

    const layer: GestureLayer = {
        start(callback) {
            if (scope) return

            stopReturns(true)

            const element = visualElement.current as Element
            scope = scopeMotion(
                element,
                (s) => callback(element, s) as void | VoidFunction,
                { onAnimate }
            )
        },
        end() {
            if (!scope) return

            scope.stop()
            scope = undefined

            const transition = visualElement.getDefaultTransition()
            const ref: MultiValueRef = {}

            for (const [node, key] of held) {
                const { base, layers } = heldKeys.get(node)!.get(key)!
                let top: GestureLayer | undefined
                layers.forEach((_, l) => (top = l))
                layers.delete(layer)

                const value = node.getValue(key)

                /**
                 * A layer started later still holds it.
                 */
                if (top !== layer || !value) continue

                let target = getRestingValue(node, key, base)
                layers.forEach((v) => (target = v))

                const valueTransition = getValueTransition(transition, key)
                const out = valueTransition?.out

                value.run(
                    startValueAnimation(
                        ref,
                        key,
                        value,
                        target,
                        (out === true ? valueTransition : out) ||
                            valueTransition ||
                            {},
                        node
                    )
                )
                returning.push([node, key, value.animation])
            }

            held = []
            ref.animation?.start()
        },
        stop() {
            scope?.stop()
            scope = undefined
            for (const [node, key] of held) {
                heldKeys.get(node)?.get(key)?.layers.delete(layer)
            }
            held = []
            stopReturns()
        },
    }

    return layer
}

/**
 * Start or end a `while{Gesture}` prop of a motion component. A function
 * runs in its own layer, otherwise the animation state handles it.
 */
export function setGestureActive(
    visualElement: VisualElement<any>,
    type: "whileHover" | "whileTap" | "whileFocus",
    isActive: boolean
) {
    const prop = visualElement.props[type]
    let layers = gestureLayers.get(visualElement)
    let layer = layers?.[type]

    isActive || layer?.end()

    if (typeof prop === "function") {
        if (isActive) {
            layers || gestureLayers.set(visualElement, (layers = {}))
            layer ||= layers[type] = createGestureLayer(visualElement)
            layer.start(prop)
        }
    } else {
        visualElement.animationState?.setActive(type, isActive)
    }
}

/**
 * Stop everything the gesture functions of a motion component started.
 */
export function stopGestureFunctions(visualElement: VisualElement<any>) {
    const layers = gestureLayers.get(visualElement)
    for (const type in layers) layers[type].stop()
    gestureLayers.delete(visualElement)
}
