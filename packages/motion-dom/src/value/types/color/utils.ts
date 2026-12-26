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
            v.startsWith(type)) ||
            (testProp &&
                v != null &&
                Object.prototype.hasOwnProperty.call(v, testProp))
    )
}

const channelRegex = /-?[\d.]+(?:e[-+]?\d+)?%?/giu

/**
 * A percentage is a share of the channel's range, so 50% alpha is 0.5
 * and 100% red is 255.
 */
const parseChannel = (v: string, range: number) =>
    v.endsWith("%") ? (parseFloat(v) * range) / 100 : parseFloat(v)

export const splitColor =
    <V extends RGBA | HSLA>(
        aName: string,
        bName: string,
        cName: string,
        range: number
    ) =>
    (v: string | Color): V => {
        if (typeof v !== "string") return v as any

        const [a, b, c, alpha = "1"] = v.match(channelRegex) as string[]

        return {
            [aName]: parseChannel(a, range),
            [bName]: parseChannel(b, range),
            [cName]: parseChannel(c, range),
            alpha: parseChannel(alpha, 1),
        } as V
    }
