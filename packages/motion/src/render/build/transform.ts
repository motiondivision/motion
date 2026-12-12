import { transformPropOrder } from "../transform-props"
import { formatValue } from "./units"

export type TransformTemplate = (
    transform: Record<string, any>,
    generatedTransform: string
) => string

const fnNames: Record<string, string> = {
    x: "translateX",
    y: "translateY",
    z: "translateZ",
    transformPerspective: "perspective",
}

/**
 * Composes the independent transform values in `latest` into one
 * `transform` string, in `transformPropOrder` whatever the key order.
 * Values at their default (0, or 1 for scales) are left out. Returns
 * `"none"` when every value is at its default.
 *
 * With a `transformTemplate`, returns its result. It receives the formatted
 * transform values by name and the generated string ("" when every value is
 * at its default).
 */
export const buildTransform = (
    latest: Record<string, any>,
    transformTemplate?: TransformTemplate
): string => {
    let generated = ""
    const values: Record<string, any> | undefined = transformTemplate
        ? {}
        : undefined

    for (let i = 0; i < transformPropOrder.length; i++) {
        const key = transformPropOrder[i]
        const value = latest[key]
        if (value === undefined) continue

        const formatted = formatValue(key, value)
        if (values) values[key] = formatted

        if (
            (typeof value === "number" ? value : parseFloat(value)) !==
            (key.startsWith("scale") ? 1 : 0)
        ) {
            generated += `${fnNames[key] || key}(${formatted}) `
        }
    }

    generated = generated.trim()

    return values ? transformTemplate!(values, generated) : generated || "none"
}
