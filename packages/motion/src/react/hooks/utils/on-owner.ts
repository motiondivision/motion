import type { MotionValue } from "../../../value/index"

/**
 * Calls `onVisualElement(ve)` when `value` gets a visual element as its
 * owner: the first element whose `style` (or props) render it. Visual
 * elements claim values that have no owner yet (`value.owner ||= ve`).
 */
export const onOwner = (
    value: MotionValue,
    onVisualElement: (visualElement: any) => void
) => {
    let owner: any = value.owner
    Object.defineProperty(value, "owner", {
        get: () => owner,
        set: (next) => {
            owner = next
            next?.values && onVisualElement(next)
        },
        configurable: true,
    })
}

/**
 * Accelerated (compositor) style values.
 */
export const acceleratedValues = /* @__PURE__ */ new Set([
    "opacity",
    "clipPath",
    "filter",
    "transform",
])
