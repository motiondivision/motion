import { frame, frameData } from "../../frame"
import { isAnimationControls } from "../render/visual-state"
import { resolveVariant } from "./animate"
import type { AnimatedElement } from "./animate"
import { createAnimationState, getVariantParent } from "./state"

let id = 0

/**
 * The `animate` prop and the other animation states, variants and
 * animation controls for one element. Registers the element with its
 * variant parent, so the parent's variant changes reach it.
 */
export const AnimationFeature = (ve: AnimatedElement) => {
    const state =
        ve.animationState_ || (ve.animationState_ = createAnimationState(ve))
    const { initial } = ve.getProps()
    ;(ve as any).initialKeys_ =
        initial && new Set(Object.keys((ve as any).baseTarget_))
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
    const initialValues =
        element.initialValues_ ||
        (element.initialValues_ = { ...ve.latestValues })

    return {
        mount: () => {
            parent = getVariantParent(ve)
            parent &&
                (
                    parent.variantChildren_ ||
                    (parent.variantChildren_ = new Set())
                ).add(ve)
            update()
            /**
             * Mounted again after an unmount (a Suspense boundary that
             * suspended again, Activity): values return to their initial
             * state, unless the presence keeps them, and the mount
             * animation plays again. One mounted again only to exit keeps
             * its values, to exit from what it showed.
             */
            if (element.remount_) {
                element.remount_ = false
                const presence = ve.presenceContext
                if (
                    !presence?.keepValuesOnRemount &&
                    presence?.isPresent !== false
                ) {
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
            ve.animationState_ = undefined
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
    let isComplete = false
    let unregister: VoidFunction | undefined

    return {
        mount: () => {
            const { register } = ve.presenceContext || {}
            unregister = register?.(featureId, () => ve.current)
        },
        update: () => {
            const presence = ve.presenceContext
            const state = ve.animationState_
            if (!presence || !state) return
            const present = presence.isPresent
            if (present === isPresent) return
            const wasSet = isPresent !== undefined
            isPresent = present
            if (!wasSet && present) return
            if (present && isComplete) {
                /**
                 * Back after its exit finished: values return to `initial`
                 * and the enter animation plays again.
                 */
                isComplete = false
                const { initial } = ve.getProps()
                for (const definition of [initial].flat()) {
                    const { transition, transitionEnd, ...target } =
                        resolveVariant(ve, definition) || {}
                    for (const key in target) {
                        const value = [target[key]].flat()[0]
                        ve.getValue(key, value)!.jump(value)
                    }
                }
                state.reset()
                state.isInitial_ = false
                state.animateChanges()
                return
            }
            isComplete = false
            const startedAt = frameData.timestamp
            const done = () => {
                if (ve.presenceContext?.isPresent === false) {
                    isComplete = true
                    ve.presenceContext.onExitComplete?.(featureId)
                }
            }
            // An exit is complete on a frame at the earliest, even an instant one.
            state.exitDone_ = () =>
                frameData.timestamp === startedAt ? frame.update(done) : done()
            state.setActive("exit", !present)
        },
        unmount: () => unregister?.(),
    }
}
