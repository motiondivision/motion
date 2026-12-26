"use client"

import {
    isMotionValue,
    rootProjectionNode,
    type VisualElement,
} from "motion-dom"
import { warnOnce } from "motion-utils"
import * as React from "react"
import {
    forwardRef,
    memo,
    useContext,
    useEffect,
    useReducer,
    useRef,
} from "react"
import { LayoutGroupContext } from "../context/LayoutGroupContext"
import { LazyContext } from "../context/LazyContext"
import { MotionConfigContext } from "../context/MotionConfigContext"
import { MotionContext, MotionContextProps } from "../context/MotionContext"
import { useCreateMotionContext } from "../context/MotionContext/create"
import { DOMMotionComponents } from "../render/dom/types"
import { useRender } from "../render/dom/use-render"
import { isSVGComponent } from "../render/dom/utils/is-svg-component"
import { HTMLRenderState } from "../render/html/types"
import { useHTMLVisualState } from "../render/html/use-html-visual-state"
import { SVGRenderState } from "../render/svg/types"
import { useSVGVisualState } from "../render/svg/use-svg-visual-state"
import { CreateVisualElement } from "../render/types"
import { isShallowEqual } from "../utils/is-shallow-equal"
import { useConstant } from "../utils/use-constant"
import { getInitializedFeatureDefinitions } from "./features/definitions"
import { loadFeatures } from "./features/load-features"
import { FeatureBundle, FeaturePackages } from "./features/types"
import { MotionProps } from "./types"
import { motionComponentSymbol } from "./utils/symbol"
import { useMotionRef } from "./utils/use-motion-ref"
import { useVisualElement } from "./utils/use-visual-element"

export interface MotionComponentConfig<
    TagName extends keyof DOMMotionComponents | string = "div"
> {
    preloadedFeatures?: FeatureBundle
    createVisualElement?: CreateVisualElement
    Component: TagName | React.ComponentType<React.PropsWithChildren<unknown>>
    forwardMotionProps?: boolean
}

export type MotionComponentProps<Props> = {
    [K in Exclude<keyof Props, keyof MotionProps>]?: Props[K]
} & MotionProps

export type MotionComponent<T, P> = T extends keyof DOMMotionComponents
    ? DOMMotionComponents[T]
    : React.ComponentType<
          Omit<MotionComponentProps<P>, "children"> & {
              children?: "children" extends keyof P
                  ? P["children"] | MotionComponentProps<P>["children"]
                  : MotionComponentProps<P>["children"]
          }
      >

export interface MotionComponentOptions {
    forwardMotionProps?: boolean
    /**
     * Specify whether the component renders an HTML or SVG element.
     * This is useful when wrapping custom SVG components that need
     * SVG-specific attribute handling (like viewBox animation).
     * By default, Motion auto-detects based on the component name,
     * but custom React components are always treated as HTML.
     */
    type?: "html" | "svg"
}

/**
 * A hook of components that fetch features. It returns the component that
 * measures their layout, which mounts before the layout feature arrives.
 */
export type UseFeatures = (
    props: MotionProps,
    context: MotionContextProps
) => React.ComponentType<MotionProps & { visualElement: VisualElement }>

/**
 * Create a `motion` component.
 *
 * This function accepts a Component argument, which can be either a string (ie "div"
 * for `motion.div`), or an actual React component.
 *
 * Alongside this is a config option which provides a way of rendering the provided
 * component "offline", or outside the React render cycle.
 */
export function createMotionComponent<
    Props,
    TagName extends keyof DOMMotionComponents | string = "div"
>(
    Component: TagName | string | React.ComponentType<Props>,
    { forwardMotionProps = false, type }: MotionComponentOptions = {},
    preloadedFeatures?: FeaturePackages,
    createVisualElement?: CreateVisualElement<Props, TagName>,
    useFeatures?: UseFeatures
) {
    preloadedFeatures && loadFeatures(preloadedFeatures)

    /**
     * Determine whether to use SVG or HTML rendering based on:
     * 1. Explicit `type` option (highest priority)
     * 2. Auto-detection via `isSVGComponent`
     */
    const isSVG = type ? type === "svg" : isSVGComponent(Component)
    const useVisualState = isSVG ? useSVGVisualState : useHTMLVisualState

    function MotionDOMComponent(
        props: MotionComponentProps<Props>,
        externalRef?: React.Ref<HTMLElement | SVGElement>
    ) {
        /**
         * If we need to measure the element we load this functionality in a
         * separate class component in order to gain access to getSnapshotBeforeUpdate.
         */
        let MeasureLayout: undefined | React.ComponentType<MotionProps>

        const layoutId = useLayoutId(props)

        /**
         * An element that mounts with the layoutId of one that's already
         * rendered takes over from it with a shared layout animation, so
         * visually it has already entered. Mount it as if initial={false}
         * rather than replaying its entrance.
         *
         * Only when it has an initial: without one there's no entrance to
         * skip, and initial={false} would make its animate values its base
         * values, so removing them later wouldn't return it to its defaults.
         */
        if (
            useConstant(
                () =>
                    !!rootProjectionNode.current?.sharedNodes.get(layoutId!)
                        ?.lead && props.initial
            )
        ) {
            props = { ...props, initial: false }
        }

        const configAndProps = {
            ...useContext(MotionConfigContext),
            ...props,
            layoutId,
        }

        const { isStatic, isValidProp } = configAndProps

        const context = useCreateMotionContext<HTMLElement | SVGElement>(props)

        const visualState = useVisualState(props, isStatic)

        /**
         * A static component renders its motion values' latest values, so
         * it renders again when they change, as memo stops its parent's
         * renders from reaching it.
         */
        isStatic && useRenderOnChange(props)

        if (!isStatic && typeof window !== "undefined") {
            /**
             * A development-only check. useVisualElement reads LazyContext
             * too, so production doesn't need this read to subscribe to it.
             */
            if (process.env.NODE_ENV !== "production")
                useStrictMode(configAndProps, preloadedFeatures)

            /**
             * Fetches the features these props need, and returns the
             * component that measures layout until they arrive. It's
             * fixed for the life of the component, so this hook is always
             * or never called.
             */
            const FetchedMeasureLayout = useFeatures?.(configAndProps, context)

            /**
             * A component keeps the MeasureLayout it first renders.
             * Features are shared by every component on the page, and
             * components that fetch theirs load a MeasureLayout of their
             * own. One given in place of another would mount, and a mount
             * takes no snapshot of the layout before it changes.
             */
            const measure = useRef<typeof MeasureLayout>(undefined)

            const layoutProjection = getProjectionFunctionality(configAndProps)

            /**
             * Create a VisualElement for this component. A VisualElement provides a common
             * interface to renderer-specific APIs (ie DOM/Three.js etc) as well as
             * providing a way of rendering to these APIs outside of the React render loop
             * for more performant animations and interactions
             */
            context.visualElement = useVisualElement(
                Component,
                visualState,
                configAndProps,
                createVisualElement,
                layoutProjection.ProjectionNode,
                isSVG
            )

            /**
             * Keep measuring for the render that removes a layoutId, so the
             * node can leave its stack.
             */
            if (
                layoutProjection.isEnabled ||
                context.visualElement?.projection?.options.layoutId
            )
                MeasureLayout = measure.current ||=
                    FetchedMeasureLayout || layoutProjection.MeasureLayout
        }

        /**
         * The mount order and hierarchy is specific to ensure our element ref
         * is hydrated by the time features fire their effects.
         */
        return (
            <MotionContext.Provider value={context}>
                {MeasureLayout && context.visualElement ? (
                    <MeasureLayout
                        visualElement={context.visualElement}
                        {...configAndProps}
                    />
                ) : null}
                {useRender<Props, TagName>(
                    Component,
                    props,
                    useMotionRef<
                        HTMLElement | SVGElement,
                        HTMLRenderState | SVGRenderState
                    >(visualState, context.visualElement, externalRef),
                    visualState,
                    isStatic,
                    forwardMotionProps,
                    isSVG,
                    isValidProp
                )}
            </MotionContext.Provider>
        )
    }

    MotionDOMComponent.displayName = `motion.${
        typeof Component === "string"
            ? Component
            : `create(${Component.displayName ?? Component.name ?? ""})`
    }`

    /**
     * A parent re-rendering with props equal to the last render's (inline
     * objects like style and animate compared a level deeper) skips this
     * component. Presence, variants and config arrive through context,
     * which still re-renders it. Layout and drag measure on every render,
     * so those always render.
     */
    /**
     * A custom component can read props a parent mutates, so it renders
     * whenever its parent does.
     */
    const ForwardRefMotionComponent: any = forwardRef(MotionDOMComponent as any)
    const MemoMotionComponent =
        typeof Component === "string"
            ? memo(ForwardRefMotionComponent, arePropsEqual)
            : ForwardRefMotionComponent
    MemoMotionComponent[motionComponentSymbol] = Component

    return MemoMotionComponent as MotionComponent<TagName, Props>
}

/**
 * Values can be in style or, for SVG, passed as attributes. A value set
 * while its parent renders renders this after, as React can't render two
 * components at once.
 */
function useRenderOnChange(props: MotionProps) {
    const [, render] = useReducer((n: number) => n + 1, 0)
    useEffect(() => {
        const stops: VoidFunction[] = []
        const onChange = () => queueMicrotask(render)
        const subscribe = (values: any = {}) => {
            for (const key in values) {
                const value = values[key]
                isMotionValue(value) && stops.push(value.on("change", onChange))
            }
        }
        subscribe(props)
        subscribe(props.style)
        return () => stops.forEach((stop) => stop())
    })
}

const arePropsEqual = (prev: MotionProps, next: MotionProps) =>
    !next.layout &&
    next.layoutId === undefined &&
    !next.drag &&
    isShallowEqual(prev, next, isShallowEqual)

function useLayoutId({ layoutId }: MotionProps) {
    const layoutGroupId = useContext(LayoutGroupContext).id
    return layoutGroupId && layoutId !== undefined
        ? layoutGroupId + "-" + layoutId
        : layoutId
}

function useStrictMode(
    configAndProps: MotionProps,
    preloadedFeatures?: FeaturePackages
) {
    /**
     * Check to make sure we're not rendering a motion component as a child
     * of LazyMotion, as this will break the file-size benefits of using it.
     */
    if (preloadedFeatures && useContext(LazyContext).strict) {
        const strictMessage =
            "You have rendered a `motion` component within a `LazyMotion` component. This will break tree shaking. Import and render a `m` component instead"

        /**
         * `ignoreStrict` is set by the main `Reorder`, which renders `motion`
         * on every render of every item, so warn once and point to the
         * `Reorder` that renders `m`.
         */
        if (configAndProps.ignoreStrict) {
            warnOnce(
                false,
                strictMessage + '. For Reorder, import it from "motion/react-m"',
                "lazy-strict-mode"
            )
        } else {
            // This check is already dev-only. Vite replaces NODE_ENV but
            // doesn't provide the process global that invariant checks.
            throw new Error(
                strictMessage +
                    ". See https://motion.dev/troubleshooting/lazy-strict-mode"
            )
        }
    }
}

function getProjectionFunctionality(props: MotionProps) {
    const { drag, layout } = getInitializedFeatureDefinitions()

    return {
        ...drag,
        ...layout,
        isEnabled: drag?.isEnabled(props) || layout?.isEnabled(props),
    }
}
