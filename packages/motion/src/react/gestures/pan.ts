import { createPanSession, PanSession } from "../../gestures/pan/session"
import type { VisualElement } from "../../render/VisualElement"

/**
 * `onPanSessionStart`, `onPanStart`, `onPan` and `onPanEnd`: a primary
 * pointer pressing the element, then moving 3px. The latest handler
 * props are called.
 */
export const PanGesture = (ve: VisualElement) => {
    let session: PanSession | undefined
    let element: Element | undefined

    const handler = (name: string) => (event: PointerEvent, info: any) =>
        ve.getProps()[name]?.(event, info)

    const handlers = {
        onSessionStart: handler("onPanSessionStart"),
        onStart: handler("onPanStart"),
        onMove: handler("onPan"),
        onEnd: handler("onPanEnd"),
        onSessionEnd: () => (session = undefined),
    }

    const onPointerDown = (event: PointerEvent) => {
        if (!event.isPrimary || event.button) return
        session?.end_()
        session = createPanSession(event, handlers, {
            element,
            transformPagePoint: ve.getProps().transformPagePoint,
        })
    }

    return {
        mount: () => {
            element = ve.current as Element
            element.addEventListener("pointerdown", onPointerDown as any)
        },
        unmount: () => {
            session?.end_()
            element?.removeEventListener("pointerdown", onPointerDown as any)
        },
    }
}
