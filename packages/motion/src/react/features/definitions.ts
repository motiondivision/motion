import type { ComponentType } from "react"
import type {
    FeatureDefinition,
    VisualElement,
} from "../../render/VisualElement"
import type { MotionInstance } from "../motion/use-visual-element"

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
}

/**
 * The renderer of a feature bundle: makes and drives the visual element
 * of a motion component (see `MotionInstance`).
 */
export interface Renderer extends MotionFeatureDefinition {
    /** Makes the visual element. */
    create_(instance: MotionInstance): VisualElement
    /** Gives the visual element new props and presence context. */
    update_(instance: MotionInstance): void
    /** Starts and updates the available features (`arrived`: newly arrived ones). */
    refresh_(instance: MotionInstance, arrived?: boolean): void
    /** Mounts the visual element on the rendered element. */
    mount_(instance: MotionInstance): void
    /** The props features and the visual element see. */
    props_(instance: MotionInstance): any
}

export interface FeatureBundle {
    [key: string]: MotionFeatureDefinition | undefined
    renderer?: Renderer
}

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
