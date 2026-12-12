import type { VisualElement } from "../../render/VisualElement"
import { gesture, listen, setActive } from "./utils"

/**
 * `whileFocus`: active while the element has focus that matches
 * `:focus-visible` (keyboard focus, or any focus of a text input).
 */
export const FocusGesture = /* @__PURE__ */ gesture(
    (ve: VisualElement, element: Element) => {
        const stopFocus = listen(element, "focus", () => {
            let isVisible = true
            try {
                isVisible = element.matches(":focus-visible")
            } catch {}
            isVisible && setActive(ve, "whileFocus", true)
        })
        const stopBlur = listen(element, "blur", () =>
            setActive(ve, "whileFocus", false)
        )
        return () => {
            stopFocus()
            stopBlur()
        }
    }
)
