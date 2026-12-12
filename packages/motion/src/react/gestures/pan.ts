import { createPanSession, PanSession } from "../../gestures/pan/session"
import type { VisualElement } from "../../render/VisualElement"
import { listen } from "./utils"

/**
 * `onPanSessionStart`, `onPanStart`, `onPan` and `onPanEnd`: a primary
 * pointer pressing the element, then moving 3px. The latest handler
 * props are called.
 */
export const PanGesture = (ve: VisualElement) => {
    let session: PanSession | undefined
    let stopListening: VoidFunction | undefined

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
        // Synthetic events may not say whether they are primary
        if (event.isPrimary === false || event.button) return
        session?.end_()
        session = createPanSession(event, handlers, {
            element: ve.current as Element,
            transformPagePoint: ve.getProps().transformPagePoint,
        })
    }

    return {
        mount: () => {
            stopListening = listen(
                ve.current as Element,
                "pointerdown",
                onPointerDown
            )
        },
        unmount: () => {
            session?.end_()
            stopListening?.()
        },
    }
}
