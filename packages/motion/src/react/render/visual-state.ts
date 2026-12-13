import { isMotionValue } from "../../value"
import { transformProps } from "../../render/transform-props"
import type { MotionContextProps } from "../context/MotionContext"
import type { MotionProps, PresenceContextProps } from "../types"

export const variantPropNames = [
    "initial",
    "animate",
    "whileInView",
    "whileFocus",
    "whileHover",
    "whileTap",
    "whileDrag",
    "whilePinch",
    "exit",
] as const

export const isVariantLabel = (v: unknown): v is string | string[] =>
    typeof v === "string" || Array.isArray(v)

export const isAnimationControls = (v: any): boolean =>
    !!v && typeof v === "object" && typeof v.start === "function"

/**
 * True if the component sets its own variant labels (or animation
 * controls), so its children inherit from it rather than from its parent.
 */
export const isControllingVariants = (props: MotionProps & any): boolean =>
    isAnimationControls(props.animate) ||
    variantPropNames.some((name) => isVariantLabel(props[name]))

/**
 * True if the component takes part in variant propagation.
 */
export const isVariantNode = (props: MotionProps): boolean =>
    isControllingVariants(props) || !!props.variants

/**
 * The variant labels this component passes to its motion descendants.
 */
export const getCurrentTreeVariants = (
    props: MotionProps,
    parent: MotionContextProps
): MotionContextProps => {
    if (isControllingVariants(props)) {
        const { initial, animate } = props
        return {
            initial:
                initial === false || isVariantLabel(initial)
                    ? initial
                    : undefined,
            animate: isVariantLabel(animate) ? animate : undefined,
        }
    }
    return props.inherit !== false ? parent : {}
}

/**
 * Resolves an animation definition (a target, a variant label or a dynamic
 * variant function) to a target object, using `custom` (default
 * `props.custom`).
 */
export const resolveVariantFromProps = (
    props: MotionProps,
    definition: any,
    custom: any = props.custom,
    current: Record<string, any> = {},
    velocity: Record<string, any> = {}
): any => {
    if (typeof definition === "function") {
        definition = definition(custom, current, velocity)
    }
    if (typeof definition === "string") {
        definition = props.variants?.[definition]
    }
    if (typeof definition === "function") {
        definition = definition(custom, current, velocity)
    }
    return definition
}

const isForcedValue = (key: string) =>
    transformProps.has(key) || key.startsWith("origin")

/**
 * Values from props that the visual state owns: `MotionValue`s in `style`,
 * transforms and transform origins in `style`, and, for SVG, `MotionValue`
 * attribute props (`x`/`y`/`scale` there are the `attrX`... attributes)
 * and `attrX`/`attrY`/`attrScale` props.
 * Returns their current values.
 */
export const scrapeValues = (
    props: MotionProps & Record<string, any>,
    isSVG?: boolean
): Record<string, any> => {
    const values: Record<string, any> = {}
    const { style } = props

    for (const key in style) {
        const value = (style as any)[key]
        if (isMotionValue(value)) {
            values[key] = value.get()
        } else if (isForcedValue(key)) {
            values[key] = value
        }
    }

    if (isSVG) {
        for (const key in props) {
            const value = props[key]
            if (key.startsWith("attr") && value !== undefined) {
                values[key] = isMotionValue(value) ? value.get() : value
            } else if (
                key !== "style" &&
                key !== "children" &&
                isMotionValue(value)
            ) {
                values[
                    transformProps.has(key)
                        ? "attr" + key[0].toUpperCase() + key.slice(1)
                        : key
                ] = value.get()
            }
        }
    }

    return values
}

/**
 * The values a motion component starts with: its props' values (see
 * `scrapeValues`) overridden by the resolved `initial` definition, or by
 * `animate` when the initial animation is blocked (`initial={false}` on
 * the component or its `AnimatePresence`). Keyframe arrays give their
 * first value (last when blocked). An `initial` opacity of 0 gives 0.001.
 * Variant labels are inherited from the
 * parent `context` unless the component sets its own.
 */
export const makeLatestValues = (
    props: MotionProps & Record<string, any>,
    context: MotionContextProps,
    presenceContext: PresenceContextProps | null,
    isSVG?: boolean
): Record<string, any> => {
    const values = scrapeValues(props, isSVG)
    let { initial, animate } = props

    if (
        isVariantNode(props) &&
        !isControllingVariants(props) &&
        props.inherit !== false
    ) {
        if (initial === undefined) initial = context.initial
        if (animate === undefined) animate = context.animate
    }

    const isBlocked = presenceContext?.initial === false || initial === false
    const definition = isBlocked ? animate : initial

    if (
        definition &&
        typeof definition !== "boolean" &&
        !isAnimationControls(definition)
    ) {
        const list = Array.isArray(definition) ? definition : [definition]
        for (let i = 0; i < list.length; i++) {
            const resolved = resolveVariantFromProps(props, list[i])
            if (!resolved || typeof resolved !== "object") continue

            const { transitionEnd, transition, ...target } = resolved
            for (const key in target) {
                let value = target[key]
                if (Array.isArray(value)) {
                    value = value[isBlocked ? value.length - 1 : 0]
                }
                /**
                 * An initial opacity of 0 starts at 0.001, so the element
                 * still counts as painted (for example for LCP). A motion
                 * value given in `style` keeps the exact value.
                 */
                if (
                    !isBlocked &&
                    key === "opacity" &&
                    value === 0 &&
                    !isMotionValue(props.style?.opacity)
                ) {
                    value = 0.001
                }
                if (value !== null && value !== undefined) values[key] = value
            }
            for (const key in transitionEnd) values[key] = transitionEnd[key]
        }
    }

    return values
}
