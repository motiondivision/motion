import { sanitize } from "../value-types/utils"
import { getDefaultUnit } from "./build/units"
import { transformProps } from "./transform-props"

const transformDefault = (key: string) => (key.startsWith("scale") ? 1 : 0)

/**
 * Reads one independent transform from a computed `matrix()` or
 * `matrix3d()`. Transforms the matrix can't give (skews, 3D rotations)
 * read as their default.
 */
const readTransform = (transform: string, key: string): number => {
    const match = /matrix(3d)?\(([^)]+)/.exec(transform)
    if (match) {
        const m = match[2].split(",").map(parseFloat)
        const is3d = match[1]
        const scaleX = Math.hypot(m[0], m[1])
        const scaleY = Math.hypot(m[is3d ? 4 : 2], m[is3d ? 5 : 3])
        switch (key) {
            case "x":
            case "translateX":
                return m[is3d ? 12 : 4]
            case "y":
            case "translateY":
                return m[is3d ? 13 : 5]
            case "z":
            case "translateZ":
                return is3d ? m[14] : 0
            case "scaleX":
                return scaleX
            case "scaleY":
                return scaleY
            case "scale":
                return (scaleX + scaleY) / 2
            case "rotate":
            case "rotateZ":
                return sanitize((Math.atan2(m[1], m[0]) * 180) / Math.PI)
        }
    }
    return transformDefault(key)
}

/**
 * Reads the computed value of `key` from an element: CSS variables and
 * styles as the browser reports them, independent transforms from the
 * computed transform matrix. Values the browser can't report read as 0
 * (`transform` as "none").
 */
export const readStyle = (element: Element, key: string): any => {
    const style = getComputedStyle(element)
    return transformProps.has(key)
        ? readTransform(style.transform, key)
        : (key.startsWith("--")
              ? style.getPropertyValue(key)
              : (style as any)[key]) || (key === "transform" ? "none" : 0)
}

/**
 * Reads the value of `key` from an SVG element: from its computed style if
 * it is a CSS property (or a transform; px of a unitless property as a
 * number), otherwise from its attribute
 * (`attrX` reads `x`). Path drawing values read as 0.
 */
export const readSVG = (element: SVGElement, key: string): any => {
    if (key.startsWith("path")) return 0
    if (transformProps.has(key) || key in element.style) {
        const value = readStyle(element, key)
        // Unitless ones (strokeWidth) read as numbers, as from attributes
        return getDefaultUnit(key) || !/px$/.test(value)
            ? value
            : parseFloat(value)
    }
    const name = /^attr[A-Z]/.test(key)
        ? key[4].toLowerCase() + key.slice(5)
        : key
    return element.getAttribute(name) ?? 0
}

export { transformDefault }
