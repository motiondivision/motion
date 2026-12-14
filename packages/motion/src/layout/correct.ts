import { mixNumber } from "../utils/mix-number"
import { analyseComplexValue, createTransformer } from "../value-types/complex"

/**
 * The values corrected for the scale of a projection: five radii (the
 * first five), then `boxShadow`.
 */
export const correctedKeys = [
    "borderRadius",
    "borderTopLeftRadius",
    "borderTopRightRadius",
    "borderBottomLeftRadius",
    "borderBottomRightRadius",
    "boxShadow",
]

const percent = (v: number) => v + "%"

/**
 * A px radius as percentages of the box it is shown at (`width` x
 * `height` page px), so the scale of the projection doesn't stretch it.
 * Percent radii already scale with the element and are left as they are.
 */
export const correctRadius = (
    key: string,
    value: any,
    width: number,
    height: number
) => {
    if (typeof value === "string") {
        if (value.includes("%")) return value
        value = parseFloat(value)
    }
    if (!width || !height || isNaN(value)) return
    return (
        percent((value / width) * 100) +
        (key === "borderRadius" ? " / " : " ") +
        percent((value / height) * 100)
    )
}

const isPercent = (v: any) => typeof v === "string" && v.includes("%")

/**
 * Blends two radii (px, or percentages when either is and the other is 0
 * or a percentage), as a shared animation goes from one element's radius
 * to the other's. A missing radius is 0.
 */
export const mixRadius = (from: any, to: any, p: number) => {
    const a = parseFloat(from) || 0
    const b = parseFloat(to) || 0
    const percent = isPercent(from) || isPercent(to)
    if (a && b && isPercent(from) !== isPercent(to)) return to
    const v = Math.max(mixNumber(a, b, p), 0)
    return percent ? v + "%" : v
}

const angles = ["rotate", "rotateX", "rotateY", "rotateZ", "skewX", "skewY"]

/**
 * Sets the rotations and skews of `target` to those of `from` blended
 * into `to`'s: a projection can't show them, so a shared animation blends
 * them each frame. Returns whether there were any.
 */
export const mixAngles = (target: any, from: any, to: any, p: number) => {
    let found = false
    for (const key of angles) {
        if (from[key] || to[key]) {
            found = true
            target[key] = mixNumber(
                parseFloat(from[key]) || 0,
                parseFloat(to[key]) || 0,
                p
            )
        }
    }
    return found
}

/**
 * Divides the offsets of each shadow by the scale on their axis, and the
 * blur and spread by the average scale.
 */
export const correctShadow = (value: any, sx: number, sy: number) => {
    if (typeof value !== "string") return
    const { values } = analyseComplexValue(value)
    let i = 0
    for (let j = 0; j < values.length; j++) {
        const v = values[j]
        if (typeof v === "number") {
            values[j] = v / (i ? (i > 1 ? (sx + sy) / 2 : sy) : sx)
            i++
        } else i = 0
    }
    return createTransformer(value)(values)
}
