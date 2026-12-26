import {
    repaintHook,
    transformGroups,
} from "../../animation/waapi/transforms/registry"
import { isCSSVar } from "../../render/dom/is-css-var"
import { acceleratedValues } from "../../animation/waapi/utils/accelerated-values"
import { readTransformValue } from "../../render/dom/parse-transform"
import { buildTransform } from "../../render/html/utils/build-transform"
import { nodeStore } from "../../render/store"
import {
    transformPropOrder,
    transformProps,
} from "../../render/utils/keys-transform"
import { isHTMLElement } from "../../utils/is-html-element"
import { isSVGElement } from "../../utils/is-svg-element"
import type { MotionNode, NodeRender } from "../../node/MotionNode"
import type { ResolvedValues } from "../../node/types"
import { MotionValue } from "../../value"
import { numberValueTypes } from "../../value/types/maps/number"
import type { ValueTypeMap } from "../../value/types/maps/types"
import { px } from "../../value/types/numbers/units"
import { getValueAsType } from "../../value/types/utils/get-as-type"
import { createSelectorEffect } from "../utils/create-dom-effect"
import { createEffect } from "../utils/create-effect"
import { setStyle } from "./output"

/**
 * What a write function reads from: a node, or the values of a
 * component that's rendering before it has one.
 */
export interface RenderSource {
    latestValues: ResolvedValues
    shared?: { [name: string]: NodeRender }
    getProps(): any

    /**
     * Set by a component's node, which can have a latest value that
     * was never bound.
     */
    scheduleRender?: unknown
}

/**
 * What a write function uses of an element, so it can also write to an
 * object that a component renders its first styles from.
 */
export type RenderTarget = HTMLElement | SVGElement

/**
 * A write function every key of a kind shares, e.g. each independent
 * transform writes `transform`. Made once per node.
 */
export const sharedRender = (
    node: RenderSource,
    name: string,
    create: () => NodeRender
) => {
    const shared = (node.shared ||= {})
    if (!shared[name]) (shared[name] = create()).shared = true
    return shared[name]
}

/**
 * SVG lengths that are CSS properties. Written as attributes they stay
 * unitless, but as styles they need a unit: Firefox drops `cx: 10`.
 */
const svgLengths: ValueTypeMap = { cx: px, cy: px, r: px, rx: px, ry: px }

/**
 * A latest value in its default unit, e.g. `originX: 50` -> `"50%"`.
 */
const styleValue = (node: RenderSource, key: string) =>
    getValueAsType(
        node.latestValues[key],
        numberValueTypes[key] || svgLengths[key]
    )

/**
 * The transforms record a transformTemplate is given. Without a
 * template nothing is written to it.
 */
const noTemplateTransforms = {}

/**
 * The function that writes `transform` from the node's independent
 * transforms (`x`, `scale` etc).
 */
export const getTransformRender = (
    element: HTMLElement | SVGElement,
    node: RenderSource,
    key?: string
) => {
    const render = sharedRender(node, "transform", () => {
        /**
         * The transforms bound to this node, in the order they're
         * written, so each write visits these rather than every
         * transform there is. A component can also set a latest value
         * without binding it, so it visits them all.
         */
        const keys: string[] = []
        const order = node.scheduleRender ? undefined : keys
        const { style } = element

        /**
         * An SVG element's transforms are relative to its own box, with
         * the origin at its centre, as an HTML element's are.
         */
        const isSVG =
            (element as SVGElement).ownerSVGElement !== undefined &&
            element.tagName !== "svg"

        const render = () => {
            transformGroups.get(element)?.check_()

            const { latestValues } = node

            /**
             * A `transform` value is written as any other style, and
             * takes the place of one built from independent
             * transforms.
             */
            if (latestValues.transform) return

            const { transformTemplate } = node.getProps()

            const transform = buildTransform(
                latestValues,
                transformTemplate ? {} : noTemplateTransforms,
                transformTemplate,
                order
            )

            /**
             * Passing through its defaults mid-animation, a transform
             * is kept, as none would stop the element being a
             * containing block, and starting again changes layout
             * each time. Once it ends, none is written.
             */
            const isHeld =
                transform === "none" &&
                style.transform &&
                style.transform !== "none" &&
                keys.some((key) =>
                    (node as MotionNode).values?.get(key)?.isAnimating()
                )
            style.transform = isHeld ? "translateX(0px)" : transform

            /**
             * An animation can end without writing again, e.g. a
             * WAAPI one that sets its final value before it completes.
             * Check again next frame, so none is written once it ends.
             */
            isHeld && (node as any).schedule?.(render)

            if (isSVG) {
                style.transformOrigin ||= "50% 50%"
                style.transformBox ||=
                    latestValues.transformBox ||
                    node.getProps().style?.transformBox ||
                    "fill-box"
            }
        }

        render.keys = keys
        return render
    }) as NodeRender & { keys: string[] }

    /**
     * Keep the bound transforms in the order they're written.
     */
    const { keys } = render
    const order = key ? transformPropOrder.indexOf(key) : -1
    if (order >= 0 && !keys.includes(key!)) {
        let i = keys.length
        while (i && transformPropOrder.indexOf(keys[i - 1]) > order) i--
        keys.splice(i, 0, key!)
    }

    return render
}

/**
 * The function that writes `key` to an element's style.
 */
export const getStyleRender = (
    element: HTMLElement | SVGElement,
    node: RenderSource,
    key: string
): NodeRender =>
    transformProps.has(key)
        ? getTransformRender(element, node, key)
        : key.startsWith("origin")
        ? sharedRender(node, "origin", () => () => {
              element.style.transformOrigin = `${
                  styleValue(node, "originX") ?? "50%"
              } ${styleValue(node, "originY") ?? "50%"} ${
                  styleValue(node, "originZ") ?? 0
              }`
          })
        : getValueRender(element, node, key)

/**
 * The function that writes a style or a CSS variable.
 */
const getValueRender = (
    element: HTMLElement | SVGElement,
    node: RenderSource,
    key: string
) => {
    /**
     * A style animating on the main thread repaints the element every
     * frame. Count it, as with too many such elements, transforms cost
     * less on the main thread than on the compositor. A CSS variable is
     * never composited.
     */
    const isComposited = acceleratedValues.has(key)

    return () => {
        if (!isComposited) {
            const value = (node as MotionNode).values?.get(key)
            value?.isAnimating() && repaintHook.mark?.(element, value)
        }

        setStyle(element, key, styleValue(node, key) as string)
    }
}

export const addStyleValue = (
    element: HTMLElement | SVGElement,
    node: MotionNode,
    key: string,
    value?: MotionValue
) => node.set(key, value, getStyleRender(element, node, key))

export type StyleSubject = HTMLElement | SVGElement

export const isStyleSubject = (subject: unknown): subject is StyleSubject =>
    isHTMLElement(subject) || isSVGElement(subject)

/**
 * Reads the current value of a style from the element, as the initial
 * keyframe when `animate()` targets an element via this effect. Transforms
 * are parsed out of the computed matrix; everything else is the computed
 * style. Units aren't converted to match the target keyframes. A style
 * the browser can't report is 0, as a VisualElement reports it.
 */
export const readStyleValue = (element: StyleSubject, key: string) => {
    if (transformProps.has(key)) {
        return readTransformValue(element as HTMLElement, key)
    }

    const computedStyle = getComputedStyle(element)
    const value = isCSSVar(key)
        ? computedStyle.getPropertyValue(key)
        : computedStyle[key as any]

    return (typeof value === "string" && value.trim()) || 0
}

/**
 * The per-element effect `animate()` binds through, so HTML values share
 * a node with a direct `styleEffect()` call and with the element's motion
 * component, if it has one. The exported `styleEffect` is this wrapped to
 * also accept selectors. `animate()` attaches the `test` and `read` hooks
 * (see animation/animate/element.ts), so a `styleEffect()` import alone
 * doesn't bundle the computed-style readers.
 */
export const styleSubjectEffect = /*@__PURE__*/ createEffect(addStyleValue, {
    nodes: nodeStore,
})

export const styleEffect =
    /*@__PURE__*/ createSelectorEffect(styleSubjectEffect)
