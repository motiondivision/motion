import {
    useContext,
    useEffect,
    useInsertionEffect,
    useRef,
    type Ref,
} from "react"
import type { ResolvedValues } from "../../animation/types"
import type { VisualElement } from "../../render/VisualElement"
import { isMotionValue } from "../../value"
import { LazyContext } from "../context/LazyContext"
import type { MotionConfigContextProps } from "../context/MotionConfigContext"
import { MotionContext } from "../context/MotionContext"
import { PresenceContext } from "../context/PresenceContext"
import type { FeatureBundle, Renderer } from "../features/definitions"
import type { OnDemandFeatures } from "../features/registry"
import { useComposedRefs } from "../utils/use-composed-refs"
import { useIsomorphicLayoutEffect } from "../utils/use-isomorphic-effect"

/**
 * The state a motion component keeps for its visual element. The
 * component only keeps it up to date; the renderer (part of every
 * feature bundle) makes and drives the visual element, so a component
 * without features carries none of that code.
 */
export interface MotionInstance {
    /** The visual element, once a renderer has made it, and its renderer. */
    ve_?: VisualElement
    r_?: Renderer
    /** The latest props, `MotionConfig` options, layout group id and presence. */
    props_: any
    config_: MotionConfigContextProps
    group_?: string
    presence_: any
    /**
     * The values rendered at the first render, and the values of props
     * (motion values, transforms in `style`...) then.
     */
    latest_: ResolvedValues
    rendered_: ResolvedValues
    isSVG_: boolean
    /** The parent motion component's context. */
    parent_: any
    /** The rendered element. */
    element_?: any
    /**
     * The `style` of the latest render, and the style the
     * visual element last wrote its values after.
     */
    style_?: any
    wroteStyle_?: any
    /** Whether the component's effects are mounted. */
    mounted_?: boolean
    /** The features available now. */
    definitions_: () => FeatureBundle
    /** The visual element, made if a renderer is available. */
    get_: () => VisualElement | undefined
    /** Takes up features fetched on demand. */
    load_?: VoidFunction
}

/**
 * Keeps a motion component's visual element. It is made by the renderer
 * of the available features (the component's own `features`, the nearest
 * `LazyMotion`'s and, with `onDemand`, the ones fetched on demand): at the
 * first render if one is there, otherwise when one arrives, without a
 * React render. Without one (an `m` component outside `LazyMotion`) the
 * component only renders.
 *
 * - insertion effect: new props and presence;
 * - ref: mounts the visual element on the rendered element, and
 *   unmounts it when the element goes;
 * - layout effect: starts and updates features;
 * - effect: animates changes of the animation props.
 *
 * Returns the visual element (if any), the ref to give the element and
 * the component's state.
 */
export const useVisualElement = (
    props: any,
    config: MotionConfigContextProps,
    group: string | undefined,
    latest: ResolvedValues,
    rendered: ResolvedValues,
    externalRef: Ref<any> | undefined,
    isSVG: boolean,
    features?: FeatureBundle,
    onDemand?: OnDemandFeatures
): [VisualElement | undefined, Ref<any>, MotionInstance] => {
    const presence = useContext(PresenceContext)
    const lazy = useContext(LazyContext)
    const parent = useContext(MotionContext)
    const state = useRef<MotionInstance | null>(null)

    const instance: MotionInstance = (state.current ||= {
        props_: props,
        config_: config,
        presence_: presence,
        latest_: latest,
        rendered_: rendered,
        isSVG_: isSVG,
        parent_: parent,
        definitions_: () => ({
            ...features,
            ...lazy.features,
            ...onDemand?.registry_,
        }),
        get_: () =>
            instance.ve_ ||
            instance.definitions_().renderer?.create_!(instance),
    })
    instance.props_ = props
    instance.config_ = config
    instance.group_ = group
    instance.presence_ = presence

    const ve = instance.get_()
    const { children } = props

    /**
     * Takes up the features available now (`arrived`: newly arrived ones,
     * which also animate the current animation props).
     */
    const refresh = (arrived?: boolean) =>
        instance.mounted_ &&
        instance.get_() &&
        instance.r_!.refresh_(instance, arrived)

    useInsertionEffect(() => {
        instance.ve_ && instance.r_!.update_(instance)
    })

    useIsomorphicLayoutEffect(() => {
        const { listeners } = lazy
        const arrive = () => refresh(true)
        instance.mounted_ = true
        listeners?.add(arrive)
        return () => {
            listeners?.delete(arrive)
            instance.mounted_ = false
            /**
             * Without an element (`Fragment`) no ref unmounts the visual
             * element: it is unmounted here, unless the effects mount
             * again first (strict mode).
             */
            instance.element_ === undefined &&
                queueMicrotask(
                    () => instance.mounted_ || instance.ve_?.unmount()
                )
        }
    }, [])

    useIsomorphicLayoutEffect(() => {
        onDemand?.request_(props, (instance.load_ ||= () => refresh(true)))
        refresh()
    })

    /**
     * A motion value child updates the text without a React render.
     */
    useIsomorphicLayoutEffect(
        () =>
            isMotionValue(children)
                ? children.on("change", (text) => {
                      instance.element_ &&
                          (instance.element_.textContent = text)
                  })
                : undefined,
        [children]
    )

    useEffect(() => {
        instance.ve_?.animationState_?.animateChanges()
    })

    return [
        ve,
        useComposedRefs(
            useRef((element: any) => {
                instance.element_ = element
                instance.ve_ && instance.r_!.mount_(instance)
            }).current,
            externalRef
        ),
        instance,
    ]
}
