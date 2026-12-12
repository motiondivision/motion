import type { VisualElement } from "../../render/VisualElement"
import { gesture, setActive } from "./utils"

/**
 * `whileFocus`: active while the element has focus that matches
 * `:focus-visible` (keyboard focus, or any focus of a text input).
 */
export const FocusGesture = /* @__PURE__ */ gesture(
    (ve: VisualElement, element: Element) => {
        const controller = new AbortController()
        const on = (type: string, isActive: () => boolean) =>
            element.addEventListener(
                type,
                () =>
                    isActive() && setActive(ve, "whileFocus", type === "focus"),
                { signal: controller.signal }
            )
        on("focus", () => {
            try {
                return element.matches(":focus-visible")
            } catch {
                return true
            }
        })
        on("blur", () => true)
        return () => controller.abort()
    }
)
