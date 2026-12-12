import {
    createElement,
    forwardRef,
    Fragment,
    useContext,
    useMemo,
    useRef,
} from "react"
import { isMotionValue } from "../../value"
import { MotionConfigContext } from "../context/MotionConfigContext"
import { MotionContext } from "../context/MotionContext"
import { PresenceContext } from "../context/PresenceContext"
import { buildElementProps } from "../render/build-props"
import {
    getCurrentTreeVariants,
    makeLatestValues,
    scrapeValues,
} from "../render/visual-state"
import { svgTags } from "../tags"
import { motionComponentSymbol } from "../utils/is-motion-component"
import { useComposedRefs } from "../utils/use-composed-refs"

export interface MotionComponentOptions {
    forwardMotionProps?: boolean
}

const svgTagSet = /* @__PURE__ */ new Set(svgTags)

/**
 * True if `Component` renders an SVG element (other than through a custom
 * component).
 */
export const isSVGComponent = (Component: unknown) =>
    typeof Component === "string" && svgTagSet.has(Component)

const labelsKey = (labels: unknown) =>
    Array.isArray(labels) ? labels.join(" ") : labels

/**
 * The static part of a motion component: renders the element with its
 * initial visual state (also on the server) and provides variant labels to
 * motion descendants. Animation and gestures come from features.
 */
const createStaticMotionComponent = (
    Component: any,
    { forwardMotionProps }: MotionComponentOptions = {}
) => {
    const isSVG = isSVGComponent(Component)

    const MotionComponent = forwardRef<any, any>((props, externalRef) => {
        const config = useContext(MotionConfigContext)
        const presenceContext = useContext(PresenceContext)
        const parent = useContext(MotionContext)
        const { initial, animate } = getCurrentTreeVariants(props, parent)

        const context = useMemo(
            () => ({ initial, animate }),
            // eslint-disable-next-line react-hooks/exhaustive-deps
            [labelsKey(initial), labelsKey(animate)]
        )

        const initialValues = useRef<Record<string, any> | null>(null)
        if (!initialValues.current || config.isStatic) {
            initialValues.current = makeLatestValues(
                props,
                parent,
                presenceContext,
                isSVG
            )
        }
        const latest = {
            ...scrapeValues(props, isSVG),
            ...initialValues.current,
        }

        const ref = useComposedRefs(externalRef)
        const { children } = props

        return createElement(
            MotionContext.Provider,
            { value: context },
            Component === Fragment
                ? children
                : createElement(Component, {
                      ...buildElementProps(
                          Component,
                          props,
                          latest,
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

const cached = (
    cache: Map<unknown, any>,
    Component: any,
    options?: MotionComponentOptions
) => {
    if (options || typeof Component !== "string") {
        return createStaticMotionComponent(Component, options)
    }
    let component = cache.get(Component)
    if (!component) {
        component = createStaticMotionComponent(Component)
        cache.set(Component, component)
    }
    return component
}

const motionCache = /* @__PURE__ */ new Map()
const mCache = /* @__PURE__ */ new Map()

/** motion.create() for motion/react: cached per string tag. */
export const motionComponent = (tag: any, options?: MotionComponentOptions) =>
    cached(motionCache, tag, options)

/** m.create(): a component with no features of its own. */
export const mComponent = (tag: any, options?: MotionComponentOptions) =>
    cached(mCache, tag, options)
