"use client"

import {
    AnyResolvedKeyframe,
    buildVisualProps,
    getStyleRender,
    getSVGRender,
    isForcedMotionValue,
    isMotionValue,
    MotionValue,
} from "motion-dom"
import { HTMLProps, useMemo } from "react"
import { MotionProps } from "../../motion/types"
import { ResolvedValues } from "../types"

/**
 * The props that render an element with its latest values: its style and,
 * for SVG, its attributes.
 */
export function useVisualProps(
    props: MotionProps & HTMLProps<HTMLElement>,
    latestValues: ResolvedValues,
    Component: string | React.ComponentType<any>,
    isSVG?: boolean
) {
    const visual = useMemo(
        () =>
            buildVisualProps(
                isSVG ? getSVGRender : getStyleRender,
                latestValues,
                props,
                isSVG ? Component : undefined
            ),
        [latestValues]
    )

    // The `any` isn't ideal but it is the type of createElement props argument
    const visualProps: any = { ...visual.attrs }

    /**
     * Built on each render, as only the visual values are memoised. Those
     * go over the values in the style prop that aren't motion values.
     */
    const style: ResolvedValues = {}
    const styleProp = props.style as {
        [key: string]: AnyResolvedKeyframe | MotionValue
    }

    for (const key in styleProp) {
        const value = styleProp[key]
        if (!isMotionValue(value) && !isForcedMotionValue(key, props)) {
            style[key] = value
        }
    }

    Object.assign(style, visual.style)

    if (!isSVG) {
        const { drag } = props

        if (drag && props.dragListener !== false) {
            // Disable the ghost element when a user drags
            visualProps.draggable = false

            // Disable text selection
            style.userSelect =
                style.WebkitUserSelect =
                style.WebkitTouchCallout =
                    "none"

            // Disable scrolling on the draggable direction
            style.touchAction =
                drag === true ? "none" : `pan-${drag === "x" ? "y" : "x"}`
        }

        if (
            props.tabIndex === undefined &&
            (props.onTap || props.onTapStart || props.whileTap)
        ) {
            visualProps.tabIndex = 0
        }
    }

    // Last, so style follows the other attributes in server-rendered HTML
    visualProps.style = style

    return visualProps
}
