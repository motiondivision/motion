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
 * The channels of a color string. A percentage is a share of the channel's
 * range, so 50% alpha is 0.5 and 100% red is 255.
 */
export const parseChannels = (v: string, range: number) =>
    v
        .match(/-?[\d.]+(?:e[-+]?\d+)?%?/gi)!
        .map((channel, i) =>
            channel.includes("%")
                ? (parseFloat(channel) * (i > 2 ? 1 : range)) / 100
                : parseFloat(channel)
        )
