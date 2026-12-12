import {
    createElement,
    forwardRef,
    Fragment,
    useContext,
    useMemo,
    useRef,
    type ReactElement,
} from "react"
import { invariant, warning } from "../../utils/errors"
import { isMotionValue } from "../../value"
import { LayoutGroupContext } from "../context/LayoutGroupContext"
import { LazyContext } from "../context/LazyContext"
import { MotionConfigContext } from "../context/MotionConfigContext"
import { MotionContext } from "../context/MotionContext"
import { PresenceContext } from "../context/PresenceContext"
import type { FeatureBundle } from "../features/definitions"
import type { OnDemandFeatures } from "../features/registry"
import { buildElementProps } from "../render/build-props"
import {
    getCurrentTreeVariants,
    makeLatestValues,
    scrapeValues,
} from "../render/visual-state"
import { svgTags } from "../tags"
import { motionComponentSymbol } from "../utils/is-motion-component"
import { useVisualElement } from "./use-visual-element"

export interface MotionComponentOptions {
    /** Pass motion props on to the wrapped component too. */
    forwardMotionProps?: boolean
    /** What the wrapped component renders (default: HTML, or SVG for SVG tags). */
    type?: "html" | "svg"
}

const svgTagSet = /* @__PURE__ */ new Set(svgTags)

const labelsKey = (labels: unknown) =>
    Array.isArray(labels) ? labels.join(" ") : labels

/**
 * Creates a motion component that renders `Component` (a tag name, a
 * component or `Fragment`).
 *
 * It renders the element with its initial visual state (also on the
 * server), provides variant labels and its visual element to motion
 * descendants, and, in the browser and unless `MotionConfig isStatic`,
 * drives a visual element whose features (animation, gestures, layout...)
 * come from `features`, the nearest `LazyMotion` and, with `onDemand`,
 * the features fetched on demand.
 */
export const createMotionComponent = (
    Component: any,
    { forwardMotionProps, type }: MotionComponentOptions = {},
    features?: FeatureBundle,
    onDemand?: OnDemandFeatures
) => {
    const isSVG = type
        ? type === "svg"
        : typeof Component === "string" && svgTagSet.has(Component)

    const MotionComponent = forwardRef<any, any>((props, externalRef) => {
        const config = useContext(MotionConfigContext)
        const presenceContext = useContext(PresenceContext)
        const parent = useContext(MotionContext)
        const layoutGroupId = useContext(LayoutGroupContext).id

        if (
            process.env.NODE_ENV !== "production" &&
            features &&
            useContext(LazyContext).strict
        ) {
            const message =
                "You have rendered a `motion` component within a `LazyMotion` component. This will break tree shaking. Import and render a `m` component instead"
            props.ignoreStrict
                ? warning(false, message, "lazy-strict-mode")
                : invariant(false, message, "lazy-strict-mode")
        }

        const { initial, animate } = getCurrentTreeVariants(props, parent)

        const initialValues = useRef<Record<string, any> | null>(null)
        if (!initialValues.current || config.isStatic) {
            initialValues.current = makeLatestValues(
                props,
                parent,
                presenceContext,
                isSVG
            )
        }

        let ref = externalRef
        let visualElement: any
        let instance: any
        let featureElements: ReactElement[] | undefined

        if (!config.isStatic && typeof window !== "undefined") {
            const { layoutId, transition } = props

            /**
             * What features and the visual element see as props: the
             * `MotionConfig` options overridden by the props, the
             * transition resolved against `MotionConfig`'s, and `layoutId`
             * scoped to its `LayoutGroup`.
             */
            const motionProps = {
                ...config,
                ...props,
                transition: transition?.inherit
                    ? { ...config.transition, ...transition }
                    : transition ?? config.transition,
                layoutId:
                    layoutGroupId && layoutId !== undefined
                        ? layoutGroupId + "-" + layoutId
                        : layoutId,
            }

            let definitions: FeatureBundle
            ;[visualElement, ref, definitions, instance] = useVisualElement(
                motionProps,
                initialValues.current,
                externalRef,
                isSVG,
                features,
                onDemand
            )

            for (const key in definitions) {
                const { Component: Feature, isEnabled } = definitions[key]
                Feature &&
                    visualElement &&
                    isEnabled(motionProps) &&
                    (featureElements ||= []).push(
                        createElement(Feature, {
                            key,
                            visualElement,
                            props: motionProps,
                        })
                    )
            }
        }

        /**
         * `instance_` lets a descendant whose visual element is created
         * when features arrive create this one first (its parent).
         */
        const context = useMemo(
            () => ({ initial, animate, visualElement, instance_: instance }),
            // eslint-disable-next-line react-hooks/exhaustive-deps
            [visualElement, labelsKey(initial), labelsKey(animate)]
        )

        const { children } = props

        return createElement(
            MotionContext.Provider,
            { value: context },
            featureElements,
            Component === Fragment
                ? children
                : createElement(Component, {
                      ...buildElementProps(
                          Component,
                          props,
                          {
                              ...scrapeValues(props, isSVG),
                              ...initialValues.current,
                          },
                          presenceContext,
                          forwardMotionProps,
                          config.isValidProp,
                          isSVG
                      ),
                      ref,
                      children: isMotionValue(children)
                          ? children.get()
                          : children,
                  })
        )
    })

    ;(MotionComponent as any)[motionComponentSymbol] = Component
    return MotionComponent
}
