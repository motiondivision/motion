import { isVariantLabel } from "../render/visual-state"
import { invariant } from "../../utils/errors"
import { useConstant } from "../utils/use-constant"
import { useIsomorphicLayoutEffect } from "../utils/use-isomorphic-effect"
import {
    animateVisualElement,
    resolveVariant,
    type AnimatedElement,
} from "./animate"

export interface AnimationControls {
    subscribe(ve: AnimatedElement): VoidFunction
    start(definition: any, transitionOverride?: any): Promise<any>
    set(definition: any): void
    stop(): void
    mount(): VoidFunction
}

/**
 * Sets an element's values to a definition at once, and, for variant
 * labels, its variant children's.
 */
const setValues = (ve: AnimatedElement, definition: any): void => {
    if (isVariantLabel(definition)) {
        const labels = Array.isArray(definition) ? definition : [definition]
        labels.forEach((label) => {
            setTarget(ve, resolveVariant(ve, label))
            ve.variantChildren_?.forEach((child) => setValues(child, label))
        })
    } else {
        setTarget(ve, resolveVariant(ve, definition))
    }
}

const setTarget = (ve: AnimatedElement, resolved: any) => {
    if (!resolved) return
    const { transition, transitionEnd, ...target } = resolved
    const values = { ...target, ...transitionEnd }
    for (const key in values) {
        let value = values[key]
        if (Array.isArray(value)) value = value[value.length - 1]
        const motionValue = ve.getValue(key, value)!
        motionValue.jump(value)
    }
}

/**
 * Animation controls: start, set and stop the animations of every motion
 * component given them as `animate`.
 */
export const animationControls = (): AnimationControls => {
    const subscribers = new Set<AnimatedElement>()
    let hasMounted = false

    const controls: AnimationControls = {
        subscribe: (ve) => {
            subscribers.add(ve)
            return () => void subscribers.delete(ve)
        },
        start: (definition, transitionOverride) => {
            if (process.env.NODE_ENV !== "production") {
                invariant(
                    hasMounted,
                    "controls.start() should only be called after a component has mounted. Consider calling within a useEffect hook."
                )
            }
            return Promise.all(
                [...subscribers].map((ve) =>
                    animateVisualElement(ve, definition, { transitionOverride })
                )
            )
        },
        set: (definition) => {
            if (process.env.NODE_ENV !== "production") {
                invariant(
                    hasMounted,
                    "controls.set() should only be called after a component has mounted. Consider calling within a useEffect hook."
                )
            }
            subscribers.forEach((ve) => setValues(ve, definition))
        },
        stop: () =>
            subscribers.forEach((ve) =>
                ve.values.forEach((value) => value.stop())
            ),
        mount: () => {
            hasMounted = true
            return () => {
                hasMounted = false
                controls.stop()
            }
        },
    }
    return controls
}

/**
 * Animation controls for motion components (`animate={controls}`), made
 * once per component and usable after mount.
 */
export const useAnimationControls = (): AnimationControls => {
    const controls = useConstant(animationControls)
    useIsomorphicLayoutEffect(controls.mount, [])
    return controls
}

export const useAnimation = useAnimationControls
