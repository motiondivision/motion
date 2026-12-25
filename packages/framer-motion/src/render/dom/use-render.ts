"use client"

import { isMotionValue } from "motion-dom"
import { Fragment, createElement, useMemo } from "react"
import type { IsValidProp } from "../../context/MotionConfigContext"
import { MotionProps } from "../../motion/types"
import { VisualState } from "../../motion/utils/use-visual-state"
import { HTMLRenderState } from "../html/types"
import { SVGRenderState } from "../svg/types"
import { DOMMotionComponents } from "./types"
import { useVisualProps } from "./use-visual-props"
import { filterProps } from "./utils/filter-props"

export function useRender<
    Props = {},
    TagName extends keyof DOMMotionComponents | string = "div"
>(
    Component: TagName | string | React.ComponentType<Props>,
    props: MotionProps,
    ref: React.Ref<HTMLElement | SVGElement>,
    {
        latestValues,
    }: VisualState<HTMLElement | SVGElement, HTMLRenderState | SVGRenderState>,
    forwardMotionProps: boolean = false,
    isSVG?: boolean,
    isValidProp?: IsValidProp
) {
    const visualProps = useVisualProps(
        props as any,
        latestValues,
        Component,
        isSVG
    )
    const filteredProps = filterProps(
        props,
        typeof Component === "string",
        forwardMotionProps,
        isValidProp
    )

    /**
     * If component has been handed a motion value as its child,
     * memoise its initial value and render that. Subsequent updates
     * will be handled by the onChange handler
     */
    const { children } = props
    const renderedChildren = useMemo(
        () => (isMotionValue(children) ? children.get() : children),
        [children]
    )

    return createElement<any>(
        Component,
        Component !== Fragment
            ? {
                  ...filteredProps,
                  ...visualProps,
                  ref,
                  children: renderedChildren,
              }
            : { children: renderedChildren }
    )
}
