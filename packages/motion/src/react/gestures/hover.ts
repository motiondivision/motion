import { hover } from "../../gestures/hover"
import type { VisualElement } from "../../render/VisualElement"
import { gesture, setActive } from "./utils"

/**
 * `whileHover`, `onHoverStart` and `onHoverEnd`. A pointer that leaves
 * while it presses the element ends the hover only when it lifts.
 */
export const HoverGesture = /* @__PURE__ */ gesture(
    (ve: VisualElement, element: Element) => {
        let isPressed = false
        let pendingEnd: PointerEvent | undefined

        const end = (event: PointerEvent) => {
            setActive(ve, "whileHover", false)
            ve.getProps().onHoverEnd?.(event)
        }

        const onUp = () => {
            isPressed = false
            removeEventListener("pointerup", onUp)
            removeEventListener("pointercancel", onUp)
            pendingEnd && end(pendingEnd)
            pendingEnd = undefined
        }

        const onDown = () => {
            isPressed = true
            addEventListener("pointerup", onUp)
            addEventListener("pointercancel", onUp)
        }

        element.addEventListener("pointerdown", onDown)
        const cancel = hover(element, (_, event) => {
            // Back over the element before the press ended
            if (pendingEnd) {
                pendingEnd = undefined
            } else {
                setActive(ve, "whileHover", true)
                ve.getProps().onHoverStart?.(event)
            }
            return (endEvent) =>
                isPressed ? (pendingEnd = endEvent) : end(endEvent)
        })

        return () => {
            cancel()
            element.removeEventListener("pointerdown", onDown)
            pendingEnd = undefined
            onUp()
        }
    }
)
