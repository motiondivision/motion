import {
    createElement,
    forwardRef,
    Fragment,
    useContext,
    useEffect,
    useMemo,
    useReducer,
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
import type { VisualElement } from "../../render/VisualElement"
import { MotionInstance, useVisualElement } from "./use-visual-element"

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
        // Fixed at the first render: it decides which hooks run.
        const isStatic = useRef(config.isStatic).current

        const initialValues = useRef<Record<string, any> | null>(null)
        if (!initialValues.current || isStatic) {
            initialValues.current = makeLatestValues(
                props,
                parent,
                presenceContext,
                isSVG
            )
        }

        const rendered = scrapeValues(props, isSVG)
        let ref = externalRef
        let visualElement: VisualElement | undefined
        let instance: MotionInstance | undefined
        let featureElements: ReactElement[] | undefined

        if (!isStatic && typeof window !== "undefined") {
            ;[visualElement, ref, instance] = useVisualElement(
                props,
                config,
                layoutGroupId,
                initialValues.current,
                rendered,
                externalRef,
                isSVG,
                features,
                onDemand
            )

            if (visualElement) {
                const definitions = instance.definitions_()
                const motionProps = instance.r_!.props_(instance)
                for (const key in definitions) {
                    const { Component: Feature, isEnabled } = definitions[key]!
                    Feature &&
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
        } else if (isStatic) {
            /**
             * Without a visual element, a static component renders again
             * when its motion values change (after any render in progress).
             */
            const [, rerender] = useReducer((n: number) => n + 1, 0)
            useEffect(() => {
                const offs = Object.values({ ...props, ...props.style })
                    .filter(isMotionValue)
                    .map((value) =>
                        value.on("change", () => queueMicrotask(rerender))
                    )
                return () => offs.forEach((off) => off())
            })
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

        let elementProps: any
        if (Component !== Fragment) {
            elementProps = buildElementProps(
                Component,
                props,
                { ...rendered, ...initialValues.current },
                presenceContext,
                forwardMotionProps,
                config.isValidProp,
                isSVG
            )
            instance && (instance.style_ = elementProps.style)
        }

        return createElement(
            MotionContext.Provider,
            { value: context },
            featureElements,
            elementProps
                ? createElement(Component, {
                      ...elementProps,
                      ref,
                      children: isMotionValue(children)
                          ? children.get()
                          : children,
                  })
                : children
        )
    })

    ;(MotionComponent as any)[motionComponentSymbol] = Component
    return MotionComponent
}
