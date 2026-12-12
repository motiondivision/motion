import type { ComponentType } from "react"
import type {
    FeatureDefinition,
    VisualElement,
} from "../../render/VisualElement"
import type { MotionInstance } from "../motion/use-visual-element"
import { hover as hoverGesture } from "../../gestures/hover"
import { press } from "../../gestures/press"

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

const define = (
    keys: string,
    Feature: MotionFeatureDefinition["Feature"] = noFeature
): MotionFeatureDefinition => ({
    isEnabled: anyProp(keys),
    Feature,
})

/**
 * A feature that sets up a gesture on the mounted element and removes it
 * on unmount.
 */
const gesture =
    (setup: (ve: VisualElement, element: any) => VoidFunction | void) =>
    (ve: VisualElement) => {
        let cancel: VoidFunction | void
        return {
            mount: () => {
                cancel = ve.current ? setup(ve, ve.current) : undefined
            },
            unmount: () => cancel?.(),
        }
    }

const setActive = (ve: VisualElement, type: string, isActive: boolean) =>
    ve.animationState?.setActive(type, isActive)

export const hover = /* @__PURE__ */ define(
    "whileHover onHoverStart onHoverEnd",
    /* @__PURE__ */ gesture((ve, element) =>
        hoverGesture(element, (_, event) => {
            setActive(ve, "whileHover", true)
            ve.getProps().onHoverStart?.(event)
            return (endEvent) => {
                setActive(ve, "whileHover", false)
                ve.getProps().onHoverEnd?.(endEvent)
            }
        })
    )
)
export const tap = /* @__PURE__ */ define(
    "whileTap onTap onTapStart onTapCancel",
    /* @__PURE__ */ gesture((ve, element) =>
        press(element, (_, event) => {
            setActive(ve, "whileTap", true)
            ve.getProps().onTapStart?.(event)
            return (endEvent, { success }) => {
                setActive(ve, "whileTap", false)
                const props = ve.getProps()
                ;(success ? props.onTap : props.onTapCancel)?.(endEvent)
            }
        })
    )
)
export const focus = /* @__PURE__ */ define(
    "whileFocus",
    /* @__PURE__ */ gesture((ve, element: Element) => {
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
    })
)
export const inView = /* @__PURE__ */ define(
    "whileInView onViewportEnter onViewportLeave"
)
export const pinch = /* @__PURE__ */ define("pinch")
