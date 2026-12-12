import { frame } from "../../frame/index"
import type { VisualElement } from "../../render/VisualElement"

/**
 * Turns the `type` animation state (`whileHover`...) of a visual element
 * on or off.
 */
export const setActive = (ve: VisualElement, type: string, isActive: boolean) =>
    ve.animationState?.setActive(type, isActive)

/**
 * Calls the `name` handler prop with `args` after the event, in the frame
 * loop: stopping the event's propagation in a handler can't stop the
 * gestures of ancestors.
 */
export const callLater = (ve: VisualElement, name: string, ...args: any[]) =>
    frame.postRender(() => ve.getProps()[name]?.(...args))

/**
 * A feature that sets up a gesture on the mounted element and removes it
 * on unmount.
 */
export const gesture =
    (setup: (ve: VisualElement, element: any) => VoidFunction | void) =>
    (ve: VisualElement) => {
        let cancel: VoidFunction | void
        return {
            mount: () => {
                cancel = ve.current ? setup(ve, ve.current) : undefined
            },
            unmount: () => cancel?.(),
        }
    }
