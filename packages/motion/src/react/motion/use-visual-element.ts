import {
    useContext,
    useEffect,
    useInsertionEffect,
    useRef,
    type Ref,
} from "react"
import type { ResolvedValues } from "../../animation/types"
import { transformProps } from "../../render/transform-props"
import type { VisualElement } from "../../render/VisualElement"
import { invariant } from "../../utils/errors"
import { isMotionValue } from "../../value"
import { LazyContext } from "../context/LazyContext"
import { MotionContext } from "../context/MotionContext"
import { PresenceContext } from "../context/PresenceContext"
import type { FeatureBundle } from "../features/definitions"
import type { OnDemandFeatures } from "../features/registry"
import { scrapeValues } from "../render/visual-state"
import { useComposedRefs } from "../utils/use-composed-refs"
import { useIsomorphicLayoutEffect } from "../utils/use-isomorphic-effect"

/**
 * The state a motion component keeps for its visual element.
 */
export interface MotionInstance {
    ve_?: VisualElement
    /** The rendered element. */
    element_?: any
    /** The latest props and presence context. */
    props_: any
    presence_: any
    /** Whether the component is mounted (between layout effects). */
    mounted_?: boolean
    /** Creates the visual element once a renderer is available. */
    ensure_: () => VisualElement | undefined
    /** Starts and updates the available features. */
    refresh_: () => VisualElement | undefined
    /** Takes up newly available features without a React render. */
    arrive_: VoidFunction
    mount_: (element: any) => void
    definitions_: () => FeatureBundle
}

const isForced = (key: string) =>
    transformProps.has(key) || key.startsWith("origin")

/**
 * Gives the visual element new props and presence context.
 *
 * Transforms and origins set as plain values in `style` are motion values
 * of the visual element: a new value in `style` is set on it (unless an
 * animation runs it), and a value removed from `style` is removed. Other
 * plain values that replace a motion value are written by the visual
 * element (React still renders the motion value's first value).
 */
const update = (ve: VisualElement, props: any, presence: any) => {
    ve.update(props, presence)
    const { style = {}, transformTemplate } = props
    const prevStyle = ve.prevProps?.style || {}
    for (const key in style) {
        const next = style[key]
        if (isMotionValue(next)) continue
        const value = ve.getValue(key)
        if (!isForced(key)) {
            isMotionValue(prevStyle[key]) && ve.setStaticValue(key, next)
        } else if (!value) {
            ve.getValue(key, ve.latestValues[key] ?? next)
        } else if (next !== prevStyle[key] && !value.isAnimating()) {
            value.set(next)
        }
    }
    for (const key in prevStyle) {
        isForced(key) && style[key] === undefined && ve.removeValue(key)
    }
    /**
     * Without its template, an element with no transform is written
     * `none` (React has removed the templated transform).
     */
    ve.prevProps?.transformTemplate &&
        !transformTemplate &&
        !style.transform &&
        ve.setStaticValue("transform", "none")
}

/**
 * Drives the visual element of a motion component. The visual element is
 * made by the `renderer` of its features (the component's own `features`,
 * the nearest `LazyMotion`'s and, with `onDemand`, the ones fetched on
 * demand): at the first render if one is there (creation has no side
 * effects beyond giving motion values in props their rendered values),
 * otherwise when one arrives, without a React render. Without one (an
 * `m` component outside `LazyMotion`) the component only renders.
 *
 * - insertion effect: new props and presence;
 * - ref: mounts the visual element on the rendered element;
 * - layout effect: starts and updates features, then renders in a
 *   microtask (values changed by effects show before the next frame);
 * - effect: animates changes of the animation props.
 *
 * Returns the visual element (if any), the ref to give the element, the
 * available features and the component's state.
 */
export const useVisualElement = (
    props: any,
    latestValues: ResolvedValues,
    externalRef: Ref<any> | undefined,
    isSVG: boolean,
    features?: FeatureBundle,
    onDemand?: OnDemandFeatures
): [VisualElement | undefined, Ref<any>, FeatureBundle, MotionInstance] => {
    const presence = useContext(PresenceContext)
    const lazy = useContext(LazyContext)
    const parent: any = useContext(MotionContext)
    const state = useRef<MotionInstance | null>(null)

    if (!state.current) {
        /**
         * The values in props at the first render.
         */
        const rendered = scrapeValues(props, isSVG)

        const instance: MotionInstance = (state.current = {
            props_: props,
            presence_: presence,
            definitions_: () => ({
                ...features,
                ...lazy.features,
                ...onDemand?.registry_,
            }),
            ensure_: () => {
                const create = instance.definitions_().renderer?.create_
                if (!instance.ve_ && create) {
                    const { props_, presence_, element_ } = instance
                    const ve: VisualElement = (instance.ve_ = create(isSVG, {
                        parent:
                            parent.visualElement || parent.instance_?.ensure_(),
                        props: props_,
                        presenceContext: presence_,
                        visualState: { latestValues: { ...latestValues } },
                        reducedMotionConfig: props_.reducedMotion,
                        blockInitialAnimation: presence_?.initial === false,
                    }))

                    /**
                     * Motion values in props start at the rendered values
                     * (for example from `initial`), unless they changed
                     * since the first render.
                     */
                    const values = ve.scrapeMotionValues_(props_)
                    for (const key in values) {
                        const value = values[key]
                        latestValues[key] !== undefined &&
                            value.get() === rendered[key] &&
                            value.set(latestValues[key])
                    }

                    /**
                     * Created after mounting: values may have changed
                     * since React rendered them, so write them all.
                     */
                    if (instance.mounted_) {
                        update(ve, props_, presence_)
                        ve.values.forEach((_, key) => ve.node_.mark_(key))
                        element_ && ve.mount(element_)
                    }
                }
                return instance.ve_
            },
            refresh_: () => {
                const ve = instance.ensure_()
                if (ve) {
                    ve.featureDefinitions = instance.definitions_()
                    ve.updateFeatures()
                    queueMicrotask(() => ve.render())
                }
                return ve
            },
            arrive_: () => {
                instance.mounted_ &&
                    instance.refresh_()?.animationState?.animateChanges()
            },
            mount_: (element) => {
                const { ve_ } = instance
                instance.element_ = element
                if (!element) return ve_?.unmount()
                if (element.style) return ve_?.mount(element)
                invariant(
                    false,
                    "motion.create() components must forward their ref to a HTML or SVG element",
                    "custom-component-ref"
                )
            },
        })
        instance.ensure_()
    }

    const instance = state.current
    instance.props_ = props
    instance.presence_ = presence
    const { children } = props

    useInsertionEffect(() => {
        instance.ve_ && update(instance.ve_, props, presence)
    })

    useIsomorphicLayoutEffect(() => {
        instance.mounted_ = true
        onDemand?.request_(props, instance.arrive_)
        instance.refresh_()
    })

    useIsomorphicLayoutEffect(() => {
        const { listeners } = lazy
        const { arrive_ } = instance
        listeners?.add(arrive_)
        return () => {
            listeners?.delete(arrive_)
            instance.mounted_ = false
        }
    }, [])

    /**
     * A motion value child updates the text without a React render.
     */
    useIsomorphicLayoutEffect(
        () =>
            isMotionValue(children)
                ? children.on("change", (latest) => {
                      instance.element_ &&
                          (instance.element_.textContent = latest)
                  })
                : undefined,
        [children]
    )

    useEffect(() => {
        instance.ve_?.animationState?.animateChanges()
    })

    return [
        instance.ve_,
        useComposedRefs(instance.mount_, externalRef),
        instance.definitions_(),
        instance,
    ]
}
