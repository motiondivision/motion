import { Color, HSLA, RGBA } from "../types"
import { singleColorRegex } from "../utils/single-color-regex"

/**
 * Returns true if the provided string is a color, ie rgba(0,0,0,0) or #000,
 * but false if a number or multiple colors
 */
export const isColorString = (type: string, testProp?: string) => (v: any) => {
    return Boolean(
        (typeof v === "string" &&
            singleColorRegex.test(v) &&
            v.toLowerCase().startsWith(type)) ||
            (testProp &&
                v != null &&
                Object.prototype.hasOwnProperty.call(v, testProp))
    )
}

function parseChannel(value: string, max?: number) {
    const channel = parseFloat(value)
    return max && value.endsWith("%") ? (channel * max) / 100 : channel
}

export const splitColor =
    <V extends RGBA | HSLA>(
        aName: string,
        bName: string,
        cName: string,
        max?: number
    ) =>
    (v: string | Color): V => {
        if (typeof v !== "string") return v as any

        // Keep percentage signs so each RGB channel can use its own unit.
        const [a, b, c, alpha] = v.match(/-?[\d.]+(?:e[-+]?\d+)?%?/gi)!

        return {
            [aName]: parseChannel(a, max),
            [bName]: parseChannel(b, max),
            [cName]: parseChannel(c, max),
            alpha: alpha !== undefined ? parseChannel(alpha, 1) : 1,
        } as V
    }
