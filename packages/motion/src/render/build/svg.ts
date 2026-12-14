import { buildHTMLStyles } from "./html"
import { formatValue } from "./units"
import { TransformTemplate } from "./transform"

/**
 * Values that SVG elements take as styles rather than attributes: the
 * transform group and the values the compositor animates.
 */
const svgStyleKeys = /* @__PURE__ */ new Set([
    "transform",
    "transformOrigin",
    "transformBox",
    "opacity",
    "clipPath",
    "filter",
])

const svgSpecialKeys = /* @__PURE__ */ new Set([
    "attrX",
    "attrY",
    "attrScale",
    "pathLength",
    "pathSpacing",
    "pathOffset",
])

export interface SVGRenderState {
    attrs: Record<string, any>
    style: Record<string, any>
}

/**
 * Builds the attributes and styles of an SVG element from `latest` values.
 *
 * - The `<svg>` element itself (`isSVGTag`) is styled like an HTML element,
 *   except `viewBox`, which is an attribute.
 * - Other elements: transforms, `opacity`, `clipPath`, `filter` and CSS
 *   variables are styles; transforms get `transform-box: fill-box` (unless
 *   `styleProp.transformBox` is set) and a centred `transform-origin`, so
 *   they behave like HTML transforms. Everything else is an attribute.
 * - `attrX`, `attrY`, `attrScale` write the `x`, `y`, `scale` attributes.
 * - `pathLength`, `pathSpacing`, `pathOffset` normalise the path length to 1
 *   and write `stroke-dasharray` (and `stroke-dashoffset` when `pathOffset`
 *   is set). `pathSpacing` defaults to `1 - pathLength`.
 *
 * Attribute names are returned in camelCase (as React props); see
 * `toAttributeName` for writing them with `setAttribute`.
 */
export const buildSVGAttrs = (
    latest: Record<string, any>,
    isSVGTag: boolean,
    transformTemplate?: TransformTemplate,
    styleProp?: Record<string, any>,
    state: SVGRenderState = { attrs: {}, style: {} }
): SVGRenderState => {
    const { attrX, attrY, attrScale, pathLength, pathSpacing, pathOffset } =
        latest
    const built = buildHTMLStyles(latest, transformTemplate)
    const { attrs, style } = state

    for (const key in built) {
        const value = built[key]
        if (key === "viewBox") {
            attrs.viewBox = value
        } else if (isSVGTag || svgStyleKeys.has(key) || key[0] === "-") {
            style[key] = value
        } else if (!svgSpecialKeys.has(key)) {
            attrs[key] = value
        }
    }

    if (!isSVGTag) {
        if (style.transform) {
            style.transformOrigin ??= "50% 50%"
            style.transformBox = styleProp?.transformBox ?? "fill-box"
        }

        if (attrX !== undefined) attrs.x = formatValue("x", attrX)
        if (attrY !== undefined) attrs.y = formatValue("y", attrY)
        if (attrScale !== undefined) attrs.scale = attrScale

        if (pathLength !== undefined) {
            attrs.pathLength = 1
            attrs.strokeDasharray = `${pathLength} ${
                pathSpacing ?? 1 - pathLength
            }`
            if (pathOffset !== undefined) attrs.strokeDashoffset = -pathOffset
        }
    }

    return state
}

/**
 * SVG attributes whose names stay camelCase in the DOM.
 */
const camelCaseAttributes = /* @__PURE__ */ new Set(
    /* @__PURE__ */ "baseFrequency diffuseConstant kernelMatrix kernelUnitLength keySplines keyTimes limitingConeAngle markerHeight markerWidth numOctaves targetX targetY surfaceScale specularConstant specularExponent stdDeviation tableValues viewBox gradientTransform gradientUnits pathLength patternContentUnits patternTransform patternUnits preserveAspectRatio primitiveUnits refX refY spreadMethod startOffset textLength lengthAdjust clipPathUnits filterUnits maskContentUnits maskUnits markerUnits pointsAtX pointsAtY pointsAtZ".split(
        " "
    )
)

const camelToDash = (key: string) =>
    key.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase())

/**
 * The DOM attribute name for a camelCase SVG attribute value name
 * (`strokeWidth` -> `stroke-width`, `viewBox` stays `viewBox`).
 */
export const toAttributeName = (key: string): string =>
    camelCaseAttributes.has(key) ? key : camelToDash(key)
