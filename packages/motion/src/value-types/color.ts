import { clamp } from "../utils/clamp"
import type { RGBA, ValueType } from "./types"
import { floatRegex, sanitize } from "./utils"

const colorRegex = /^\s*(?:#[\da-f]{3,8}|(?:rgb|hsl)a?\(.*\))\s*$/i

export const isColorString = (v: unknown): v is string =>
    typeof v === "string" && colorRegex.test(v)

/**
 * [hue (degrees), saturation (%), lightness (%), alpha] ->
 * [red, green, blue, alpha].
 */
export const hslaToRgba = ([hue, saturation, lightness, alpha]: RGBA): RGBA => {
    lightness /= 100
    const a = (saturation / 100) * Math.min(lightness, 1 - lightness)
    const channel = (n: number) => {
        const k = (n + hue / 30) % 12
        return 255 * (lightness - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))
    }
    return [channel(0), channel(8), channel(4), alpha]
}

/**
 * Parse a hex, rgb(a) or hsl(a) colour (as found by the complex value
 * tokeniser). Named colours are not parsed: the browser resolves them.
 * Channels and alpha are plain numbers (no percentages).
 */
export const parseColor = (v: string): RGBA | undefined => {
    let rgba: RGBA
    if (v[0] === "#") {
        // "#" + up to 4 digits is the short form
        rgba = (v.length < 6 ? v.replace(/\w/g, "$&$&") : v)
            .match(/\w\w/g)!
            .map((pair, i) => parseInt(pair, 16) / (i > 2 ? 255 : 1))
    } else {
        const parts = v.match(floatRegex)
        if (!parts || parts.length < 3) return
        rgba = parts.map(parseFloat)
        // Only hsl(a) has an "h" among colour function names
        if (/h/i.test(v)) rgba = hslaToRgba(rgba)
    }
    rgba[3] ??= 1
    return rgba
}

const channel = (v: number) => Math.round(clamp(0, 255, v))

/**
 * One concatenation, so no string is made for each channel.
 */
export const rgbaToString = (rgba: RGBA): string =>
    "rgba(" +
    channel(rgba[0]) +
    ", " +
    channel(rgba[1]) +
    ", " +
    channel(rgba[2]) +
    ", " +
    sanitize(clamp(0, 1, rgba[3])) +
    ")"

export const color: ValueType<RGBA | undefined> = {
    test: isColorString,
    parse: parseColor,
    transform: rgbaToString as any,
}
