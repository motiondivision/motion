import { frame } from "../../frame/index"
import type { VisualElement } from "../../render/VisualElement"

/**
 * Turns the `type` animation state (`whileHover`...) of a visual element
 * on or off.
 */
export const setActive = (ve: VisualElement, type: string, isActive: boolean) =>
    ve.animationState_?.setActive(type, isActive)

/**
 * Calls the `name` handler prop with `event` after the event, in the
 * frame loop: stopping the event's propagation in a handler can't stop
 * the gestures of ancestors.
 */
export const callLater = (ve: VisualElement, name: string, event: Event) =>
    frame.postRender(() => ve.getProps()[name]?.(event))

/**
 * Adds an event listener. Returns a function that removes it.
 */
export const listen = (
    target: EventTarget,
    type: string,
    listener: (event: any) => void
) => {
    target.addEventListener(type, listener)
    return () => target.removeEventListener(type, listener)
}

/**
 * A feature that sets up a gesture on the mounted element and removes it
 * on unmount.
 */
export const gesture =
    (setup: (ve: VisualElement, element: any) => VoidFunction) =>
    (ve: VisualElement) => {
        let cancel: VoidFunction | undefined
        return {
            mount: () => {
                cancel = ve.current ? setup(ve, ve.current) : undefined
            },
            unmount: () => cancel?.(),
        }
    }
