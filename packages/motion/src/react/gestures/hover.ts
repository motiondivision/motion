import { hover } from "../../gestures/hover"
import type { VisualElement } from "../../render/VisualElement"
import { gesture, listen, setActive } from "./utils"

/**
 * `whileHover`, `onHoverStart` and `onHoverEnd`. A pointer that leaves
 * while it presses the element ends the hover only when it lifts.
 */
export const HoverGesture = /* @__PURE__ */ gesture(
    (ve: VisualElement, element: Element) => {
        let stopPress: VoidFunction | undefined
        let pendingEnd: PointerEvent | undefined

        const end = (event: PointerEvent) => {
            setActive(ve, "whileHover", false)
            ve.getProps().onHoverEnd?.(event)
        }

        const release = () => {
            stopPress?.()
            stopPress = undefined
            pendingEnd && end(pendingEnd)
            pendingEnd = undefined
        }

        const stopDown = listen(element, "pointerdown", () => {
            if (stopPress) return
            const stopUp = listen(window, "pointerup", release)
            const stopCancel = listen(window, "pointercancel", release)
            stopPress = () => {
                stopUp()
                stopCancel()
            }
        })

        const cancel = hover(element, (_, event) => {
            // Back over the element before the press ended
            if (pendingEnd) {
                pendingEnd = undefined
            } else {
                setActive(ve, "whileHover", true)
                ve.getProps().onHoverStart?.(event)
            }
            return (endEvent) =>
                stopPress ? (pendingEnd = endEvent) : end(endEvent)
        })

        return () => {
            cancel()
            stopDown()
            pendingEnd = undefined
            release()
        }
    }
)
