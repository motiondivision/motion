import { isMotionValue } from "../../value"
import { buildHTMLStyles } from "../../render/build/html"
import { buildSVGAttrs } from "../../render/build/svg"
import { transformProps } from "../../render/transform-props"
import type { MotionProps, PresenceContextProps } from "../types"
import { isReact19 } from "../utils/react-version"
import { filterProps } from "./filter-props"

/**
 * Static values of the `style` prop: everything that isn't a `MotionValue`
 * or a transform (those come from the visual state).
 */
const copyStaticStyles = (
    style: Record<string, any> | undefined,
    target: Record<string, any> = {}
) => {
    for (const key in style) {
        const value = style[key]
        if (
            !isMotionValue(value) &&
            !transformProps.has(key) &&
            !key.startsWith("origin")
        ) {
            target[key] = value
        }
    }
    return target
}

/**
 * The props for the element a motion component renders: its passable
 * props (see `filterProps`), minus `MotionValue`s, then the values of the
 * visual state (`latest`) as `style` (and SVG attributes), merged over the
 * static styles of the `style` prop.
 *
 * Also: `draggable={false}` and touch/selection styles for drag,
 * `touch-action: none` for pinch, `tabIndex={0}` for tap props, and
 * `inert` while the component is exiting from `AnimatePresence`.
 */
export const buildElementProps = (
    Component: any,
    props: MotionProps & Record<string, any>,
    latest: Record<string, any>,
    presenceContext?: PresenceContextProps | null,
    forwardMotionProps?: boolean,
    isValidProp?: (key: string) => boolean,
    isSVG?: boolean
): Record<string, any> => {
    const isDom = typeof Component === "string"
    const elementProps = filterProps(
        props,
        isDom,
        forwardMotionProps,
        isValidProp
    )

    for (const key in elementProps) {
        if (isMotionValue(elementProps[key])) delete elementProps[key]
    }

    const { style: styleProp, transformTemplate } = props
    const style = copyStaticStyles(styleProp)

    if (isSVG) {
        const { attrs, style: svgStyle } = buildSVGAttrs(
            latest,
            Component === "svg",
            transformTemplate,
            styleProp as any
        )
        Object.assign(elementProps, attrs)
        Object.assign(style, svgStyle)
    } else {
        buildHTMLStyles(latest, transformTemplate, style)
    }

    const { drag, pinch } = props
    // Pinch takes every touch gesture, whatever drag's axis
    if (pinch) style.touchAction ??= "none"
    if (drag && props.dragListener !== false) {
        elementProps.draggable = false
        style.WebkitTouchCallout = "none"
        style.WebkitUserSelect = "none"
        style.userSelect = "none"
        style.touchAction ??=
            drag === true ? "none" : "pan-" + (drag === "x" ? "y" : "x")
    }

    if (
        props.tabIndex === undefined &&
        (props.onTap || props.onTapStart || props.onTapCancel || props.whileTap)
    ) {
        elementProps.tabIndex = 0
    }

    /**
     * `fx` marks the element for a canvas layer: an empty attribute.
     */
    if (isDom && "fx" in elementProps) {
        elementProps.fx = elementProps.fx ? "" : undefined
    }

    if (presenceContext && !presenceContext.isPresent && isDom) {
        elementProps.inert = isReact19() ? true : ""
    }

    elementProps.style = style
    return elementProps
}
