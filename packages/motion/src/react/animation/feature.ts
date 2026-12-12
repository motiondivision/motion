import { isAnimationControls } from "../render/visual-state"
import type { AnimatedElement } from "./animate"
import { createAnimationState, getVariantParent } from "./state"

let id = 0

/**
 * The `animate` prop and the other animation states, variants and
 * animation controls for one element. Registers the element with its
 * variant parent, so the parent's variant changes reach it.
 */
export const AnimationFeature = (ve: AnimatedElement) => {
    const state = (ve.animationState ||= createAnimationState(ve))
    const { initial } = ve.getProps()
    ;(ve as any).initialKeys_ =
        initial && new Set(Object.keys((ve as any).baseTarget))
    let parent: AnimatedElement | undefined
    let controls: any
    let unsubscribe: VoidFunction | undefined

    const update = () => {
        const { animate } = ve.getProps()
        if (animate !== controls) {
            unsubscribe?.()
            unsubscribe = undefined
            controls = animate
            if (isAnimationControls(animate))
                unsubscribe = animate.subscribe(ve)
        }
    }

    const element = ve as any
    const initialValues = (element.initialValues_ ||= { ...ve.latestValues })

    return {
        mount: () => {
            parent = getVariantParent(ve)
            parent && (parent.variantChildren_ ||= new Set()).add(ve)
            update()
            /**
             * Mounted again after an unmount (a Suspense boundary that
             * suspended again, Activity): values return to their initial
             * state, unless the presence keeps them, and the mount
             * animation plays again.
             */
            if (element.remount_) {
                element.remount_ = false
                if (!ve.presenceContext?.keepValuesOnRemount) {
                    for (const key in initialValues) {
                        ve.getValue(key)?.jump(initialValues[key])
                    }
                }
                state.animateChanges()
            }
        },
        update,
        unmount: () => {
            unsubscribe?.()
            parent?.variantChildren_?.delete(ve)
            state.reset()
            ve.animationState = undefined
            element.remount_ = true
        },
    }
}

/**
 * The `exit` prop: while the element's presence is removed, the `exit`
 * state is active, and the presence is told when its animation finishes.
 */
export const ExitFeature = (ve: AnimatedElement) => {
    const featureId = id++
    let isPresent: boolean | undefined
    let unregister: VoidFunction | undefined

    return {
        mount: () => {
            const { register } = ve.presenceContext || {}
            unregister = register?.(featureId)
        },
        update: () => {
            const presence = ve.presenceContext
            if (!presence || !ve.animationState) return
            const present = presence.isPresent
            if (present === isPresent) return
            const wasSet = isPresent !== undefined
            isPresent = present
            if (!wasSet && present) return
            const exit = ve.animationState.setActive("exit", !present)
            if (!present) {
                exit.then(() => presence.onExitComplete?.(featureId))
            }
        },
        unmount: () => unregister?.(),
    }
}
