import type { ComponentType } from "react"
import type {
    FeatureDefinition,
    VisualElement,
    VisualElementOptions,
} from "../../render/VisualElement"

/**
 * A feature of motion components: `isEnabled(props)` says whether a
 * component's props use it, `Feature(visualElement)` starts it for one
 * component (its `mount`, `update` and `unmount` are called by the visual
 * element). `Component`, if given, is rendered inside each motion
 * component that uses the feature, for features that need React's commit
 * phases (for example a snapshot before the DOM changes).
 */
export interface MotionFeatureDefinition extends FeatureDefinition {
    Component?: ComponentType<{ visualElement: VisualElement; props: any }>
    /** The renderer's: makes a visual element. */
    create_?: (isSVG: boolean, options: VisualElementOptions) => VisualElement
}

export type FeatureBundle = Record<string, MotionFeatureDefinition>

/**
 * True for props that set any of the space-separated `keys`.
 */
export const anyProp = (keys: string) => {
    const list = keys.split(" ")
    return (props: any) => list.some((key) => !!props[key])
}

/**
 * A feature that does nothing yet.
 */
export const noFeature = () => ({})

const define = (keys: string): MotionFeatureDefinition => ({
    isEnabled: anyProp(keys),
    Feature: noFeature,
})

export const hover = /* @__PURE__ */ define(
    "whileHover onHoverStart onHoverEnd"
)
export const tap = /* @__PURE__ */ define(
    "whileTap onTap onTapStart onTapCancel"
)
export const focus = /* @__PURE__ */ define("whileFocus")
export const inView = /* @__PURE__ */ define(
    "whileInView onViewportEnter onViewportLeave"
)
export const pinch = /* @__PURE__ */ define("pinch")
