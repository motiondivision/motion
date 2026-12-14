import { transformProps } from "../transform-props"
import { buildTransform, TransformTemplate } from "./transform"
import { formatValue } from "./units"

const isOrigin = (key: string) =>
    key === "originX" || key === "originY" || key === "originZ"

/**
 * Builds an HTML style object from `latest` values into `style`:
 * - independent transforms are composed into `transform` (see
 *   `buildTransform`); they win over a `transform` string unless they are
 *   all at their default,
 * - `originX`/`originY`/`originZ` into `transformOrigin`,
 * - CSS variables (`--name`) are copied as given,
 * - every other value is formatted with its default unit.
 */
export const buildHTMLStyles = (
    latest: Record<string, any>,
    transformTemplate?: TransformTemplate,
    style: Record<string, any> = {}
): Record<string, any> => {
    let hasTransform = false
    let hasOrigin = false

    for (const key in latest) {
        const value = latest[key]
        if (value === undefined) continue
        if (transformProps.has(key)) {
            hasTransform = true
        } else if (isOrigin(key)) {
            hasOrigin = true
        } else {
            style[key] = key[0] === "-" ? value : formatValue(key, value)
        }
    }

    if (hasTransform || transformTemplate) {
        const transform = buildTransform(latest, transformTemplate)
        if (
            transformTemplate ||
            transform !== "none" ||
            latest.transform === undefined
        ) {
            style.transform = transform
        }
    }

    if (hasOrigin) {
        const { originX = "50%", originY = "50%", originZ = "0" } = latest
        style.transformOrigin = `${formatValue(
            "originX",
            originX
        )} ${formatValue("originY", originY)} ${formatValue(
            "originZ",
            originZ
        )}`
    }

    return style
}
