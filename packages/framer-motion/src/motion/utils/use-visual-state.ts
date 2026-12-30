"use client"

import {
    isAnimationControls,
    isControllingVariants,
    ResolvedValues,
    resolveVariantFromProps,
} from "motion-dom"
import { useContext } from "react"
import { MotionContext, MotionContextProps } from "../../context/MotionContext"
import {
    PresenceContext,
    type PresenceContextProps,
} from "../../context/PresenceContext"
import { ScrapeMotionValuesFromProps } from "../../render/types"
import { useConstant } from "../../utils/use-constant"
import { resolveMotionValue } from "motion-dom"
import { MotionProps } from "../types"

export interface VisualState<Instance, _RenderState = any> {
    latestValues: ResolvedValues
    /**
     * The values of motion values given as props when latestValues was
     * made, so a node made later (lazily loaded features) can tell which
     * have changed since.
     */
    motionValues?: ResolvedValues
    onMount?: (instance: Instance) => void
}

export type UseVisualState<Instance, RenderState> = (
    props: MotionProps,
    isStatic: boolean
) => VisualState<Instance, RenderState>

export interface UseVisualStateConfig<RenderState> {
    scrapeMotionValuesFromProps: ScrapeMotionValuesFromProps
    /**
     * @deprecated Values are written by the node, which keeps no render state.
     */
    createRenderState?: () => RenderState
}

function makeLatestValues(
    props: MotionProps,
    context: MotionContextProps,
    presenceContext: PresenceContextProps | null,
    scrapeMotionValues: ScrapeMotionValuesFromProps,
    rendered: ResolvedValues
) {
    const values: ResolvedValues = {}

    const motionValues = scrapeMotionValues(props, {})
    for (const key in motionValues) {
        values[key] = rendered[key] = resolveMotionValue(motionValues[key])
    }

    let { initial, animate } = props

    /**
     * An element with variants and no labels of its own takes them from
     * the closest element above that has them.
     */
    if (
        props.variants &&
        props.inherit !== false &&
        !isControllingVariants(props)
    ) {
        if (initial === undefined) initial = context.initial
        if (animate === undefined) animate = context.animate
    }

    const isInitialAnimationBlocked =
        presenceContext?.initial === false || initial === false
    const variantToSet = isInitialAnimationBlocked ? animate : initial

    if (
        variantToSet &&
        typeof variantToSet !== "boolean" &&
        !isAnimationControls(variantToSet)
    ) {
        const list = Array.isArray(variantToSet) ? variantToSet : [variantToSet]
        for (const definition of list) {
            const resolved: any = resolveVariantFromProps(
                props,
                definition as any
            )

            for (const key in resolved) {
                if (key === "transition" || key === "transitionEnd") continue

                let valueTarget = resolved[key]

                /**
                 * Take final keyframe if the initial animation is blocked because
                 * we want to initialise at the end of that blocked animation.
                 */
                if (Array.isArray(valueTarget)) {
                    valueTarget =
                        valueTarget[
                            isInitialAnimationBlocked
                                ? valueTarget.length - 1
                                : 0
                        ]
                }

                if (valueTarget !== null) {
                    /**
                     * Opacity 0 renders as 0.001 on the server and at the
                     * first mount. Browsers don't count content at
                     * opacity 0 as painted, and a compositor opacity
                     * animation never repaints it on the main thread, so
                     * FCP and LCP would wait for the animation's end. A
                     * motion value given in style keeps its own value.
                     * A blocked initial animation keeps 0, as that is the
                     * value it rests at, and Chrome rasters content at
                     * 0.001 but not at 0.
                     */
                    values[key] =
                        key === "opacity" &&
                        valueTarget === 0 &&
                        !isInitialAnimationBlocked &&
                        !motionValues.opacity
                            ? 0.001
                            : valueTarget
                }
            }

            Object.assign(values, resolved?.transitionEnd)
        }
    }

    return values
}

export const makeUseVisualState =
    <I, RS>({
        scrapeMotionValuesFromProps,
    }: UseVisualStateConfig<RS>): UseVisualState<I, RS> =>
    (props: MotionProps, isStatic: boolean): VisualState<I, RS> => {
        const context = useContext(MotionContext)
        const presenceContext = useContext(PresenceContext)
        const make = () => {
            const motionValues: ResolvedValues = {}
            return {
                latestValues: makeLatestValues(
                    props,
                    context,
                    presenceContext,
                    scrapeMotionValuesFromProps,
                    motionValues
                ),
                motionValues,
            }
        }

        return isStatic ? make() : useConstant(make)
    }
