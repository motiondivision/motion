import { clamp } from "../../utils/clamp"

/**
 * Default units for numeric values, by value name. Numbers for these keys
 * get the unit appended when they are written as styles. Keys not listed
 * here are written as given (unitless).
 */
const px = "px"
const deg = "deg"

const units: Record<string, string> = {}

const add = (unit: string, keys: string) => {
    for (const key of keys.split(" ")) units[key] = unit
}

/**
 * Builds the table on first use, so importing a builder costs nothing until
 * it runs.
 */
const getUnits = () => {
    if (!units.x) {
        add(
            px,
            "x y z translateX translateY translateZ perspective transformPerspective originZ width height minWidth minHeight maxWidth maxHeight top right bottom left inset gap rowGap columnGap padding paddingTop paddingRight paddingBottom paddingLeft margin marginTop marginRight marginBottom marginLeft borderWidth borderTopWidth borderRightWidth borderBottomWidth borderLeftWidth borderRadius borderTopLeftRadius borderTopRightRadius borderBottomRightRadius borderBottomLeftRadius outlineWidth outlineOffset backgroundPositionX backgroundPositionY fontSize letterSpacing textIndent"
        )
        /**
         * Logical properties: paddingBlock, marginInlineStart, insetBlockEnd...
         */
        for (const prefix of ["padding", "margin", "inset"]) {
            for (const axis of ["Block", "Inline"]) {
                add(
                    px,
                    `${prefix + axis} ${prefix + axis}Start ${prefix + axis}End`
                )
            }
        }
        add(
            px,
            "blockSize inlineSize minBlockSize minInlineSize maxBlockSize maxInlineSize"
        )
        add(deg, "rotate rotateX rotateY rotateZ skew skewX skewY")
    }
    return units
}

/**
 * The default unit for a value name, or undefined if it is unitless.
 */
export const getDefaultUnit = (key: string): string | undefined =>
    getUnits()[key]

/**
 * Formats a value for writing as a style: numbers get the default unit of
 * their key, `originX`/`originY` numbers are progress values written as
 * percentages, `zIndex` is rounded, opacities are clamped to 0-1. Strings
 * are returned as given.
 */
export const formatValue = (key: string, value: any): any => {
    if (typeof value !== "number") return value
    if (key === "originX" || key === "originY") return value * 100 + "%"
    if (key === "zIndex") return Math.round(value)
    // opacity, fillOpacity, strokeOpacity
    if (key.endsWith("pacity")) return clamp(0, 1, value)
    const unit = getUnits()[key]
    return unit ? value + unit : value
}
