import { HTMLVisualElement } from "../../render/HTMLVisualElement"
import { SVGVisualElement } from "../../render/SVGVisualElement"
import { transformProps } from "../../render/transform-props"
import type { VisualElement } from "../../render/VisualElement"
import { invariant } from "../../utils/errors"
import { isMotionValue } from "../../value"
import type { MotionInstance } from "../motion/use-visual-element"
import { noFeature, type Renderer } from "./definitions"

const isForced = (key: string) =>
    transformProps.has(key) || key.startsWith("origin")

/**
 * What features and the visual element see as props: the `MotionConfig`
 * options overridden by the props, the transition resolved against
 * `MotionConfig`'s, and `layoutId` scoped to its `LayoutGroup`.
 */
const getProps = ({
    props_: props,
    config_: config,
    group_: group,
}: MotionInstance) => {
    const { layoutId, transition } = props
    return {
        ...config,
        ...props,
        transition: transition?.inherit
            ? { ...config.transition, ...transition }
            : transition ?? config.transition,
        layoutId:
            group && layoutId !== undefined ? group + "-" + layoutId : layoutId,
    }
}

/**
 * Gives the visual element the latest props and presence context.
 *
 * Transforms and origins set as plain values in `style` are motion values
 * of the visual element: a new value in `style` is set on it (unless an
 * animation runs or ran it), and a value removed from `style` is removed.
 * Other plain values that replace a motion value are written by the visual
 * element (React still renders the motion value's first value). A value
 * that an animation state returned to its `style` value follows `style`
 * again (`liveStyle_`); one an animation state controls is written again
 * after React writes the `style` value.
 */
const update = (instance: MotionInstance) => {
    const ve = instance.ve_!
    const props = getProps(instance)
    ve.update(props, instance.presence_)
    const { style = {}, transformTemplate } = props
    const prevStyle = ve.prevProps_?.style || {}
    for (const key in style) {
        const next = style[key]
        if (isMotionValue(next)) continue
        const value: any = ve.getValue(key)
        if (value?.liveStyle_) {
            next !== prevStyle[key] && value.jump(next)
        } else if (!isForced(key)) {
            isMotionValue(prevStyle[key])
                ? ve.setStaticValue(key, next)
                : value && ve.node_.mark_(key)
        } else if (!value) {
            ve.getValue(key, ve.latestValues[key] ?? next)
        } else if (
            next !== prevStyle[key] &&
            value.liveStyle_ === undefined &&
            !value.isAnimating()
        ) {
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
    ve.prevProps_?.transformTemplate &&
        !transformTemplate &&
        !style.transform &&
        ve.setStaticValue("transform", "none")
}

/**
 * Mounts the visual element on the rendered element, if it isn't yet.
 * Without an element, it is unmounted, unless an element comes back
 * before the next microtask (React swaps the ref when the given ref
 * changes, and React 19's strict mode detaches and attaches it again).
 * A component that never gets an element (`Fragment`) is unmounted by
 * `useVisualElement` instead.
 */
const mount = (instance: MotionInstance) => {
    const { ve_, element_ } = instance
    if (!element_) {
        queueMicrotask(() => instance.element_ || ve_!.unmount())
    } else if (element_.style) {
        /**
         * A new element: its values are written after the commit. If it
         * replaces another, the features (gesture listeners...) move to it.
         */
        const ve = ve_!
        const { current, features } = ve
        if (current !== element_) {
            if (current) {
                for (const key in features) features[key].unmount?.()
                ve.features = {}
            }
            ve.mount(element_)
            instance.wroteStyle_ = 0
            current && ve.updateFeatures()
        }
    } else if (process.env.NODE_ENV !== "production") {
        invariant(
            false,
            "motion.create() components must forward their ref to a HTML or SVG element",
            "custom-component-ref"
        )
    }
}

/**
 * Makes and drives the visual elements of motion components (HTML or
 * SVG). Part of every bundle, so `m` components without features carry
 * none of this. Never enabled as a feature itself.
 */
export const renderer: Renderer = {
    isEnabled: () => false,
    Feature: noFeature,
    props_: getProps,
    update_: update,
    mount_: mount,
    create_: (instance) => {
        const { props_, presence_, latest_, rendered_, parent_ } = instance
        const props = getProps(instance)
        const ve: VisualElement = (instance.ve_ = new ((instance.isSVG_
            ? SVGVisualElement
            : HTMLVisualElement) as typeof VisualElement)({
            parent: parent_.visualElement || parent_.instance_?.get_(),
            props,
            presenceContext: presence_,
            visualState: { latestValues: { ...latest_ } },
            reducedMotionConfig: props.reducedMotion,
            blockInitialAnimation_: presence_?.initial === false,
        }))
        instance.r_ = renderer

        /**
         * Motion values in props start at the rendered values (for
         * example from `initial`), unless they changed since the first
         * render.
         */
        const values = ve.scrapeMotionValues_(props_)
        for (const key in values) {
            const value = values[key]
            latest_[key] !== undefined &&
                value.get() === rendered_[key] &&
                value.set(latest_[key])
        }

        /**
         * Made after mounting: values may have changed since React
         * rendered them, so all are written.
         */
        if (instance.mounted_) {
            ;(ve as any).late_ = true
            update(instance)
            ve.values.forEach((_, key) => ve.node_.mark_(key))
            mount(instance)
        }
        return ve
    },
    refresh_: (instance, arrived) => {
        const ve = instance.ve_!
        ve.featureDefinitions = instance.definitions_() as any
        ve.updateFeatures()
        /**
         * Every known value is written again after a commit that may have
         * written over them: React writes a style only when it renders a
         * different value, so not when the element and its rendered style
         * are those of the last write (SVG attributes aren't compared).
         * Values the new props changed are written at once.
         */
        const style = !instance.isSVG_ && instance.style_
        const prev = instance.wroteStyle_
        let rewrite = arrived || !style || !prev
        if (!rewrite) {
            for (const key in style) rewrite ||= style[key] !== prev[key]
            for (const key in prev) rewrite ||= !(key in style)
        }
        instance.wroteStyle_ = style
        ;(rewrite || ve.node_.dirty_.length) &&
            queueMicrotask(() => {
                const { latestValues } = ve
                for (const key in latestValues) {
                    rewrite &&
                        latestValues[key] !== undefined &&
                        ve.node_.mark_(key)
                }
                ve.render()
            })
        arrived && ve.animationState_?.animateChanges()
    },
}
