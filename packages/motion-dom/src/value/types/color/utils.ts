import { Color, HSLA, RGBA } from "../types"
import { singleColorRegex } from "../utils/single-color-regex"

/**
 * Returns true if the provided string is a color, ie rgba(0,0,0,0) or #000,
 * but false if a number or multiple colors
 */
export const isColorString = (type: string, testProp?: string) => (v: any) =>
    typeof v === "string"
        ? v.startsWith(type) && singleColorRegex.test(v)
        : v?.[testProp!] !== undefined

/**
 * A percentage is a share of the channel's range, so 50% alpha is 0.5
 * and 100% red is 255.
 */
export const splitColor =
    <V extends RGBA | HSLA>(
        aName: string,
        bName: string,
        cName: string,
        range: number
    ) =>
    (v: string | Color): V => {
        if (typeof v !== "string") return v as any

        const [a, b, c, alpha = 1] = v
            .match(/-?[\d.]+(?:e[-+]?\d+)?%?/giu)!
            .map((channel, i) =>
                channel.includes("%")
                    ? (parseFloat(channel) * (i > 2 ? 1 : range)) / 100
                    : parseFloat(channel)
            )

        return { [aName]: a, [bName]: b, [cName]: c, alpha } as any
    }
