import { HSLA, RGBA } from "../types"

/**
 * https://www.w3.org/TR/css-color-4/#hsl-to-rgb
 */
export function hslaToRgba({ hue, saturation, lightness, alpha }: HSLA): RGBA {
    hue = ((hue % 360) + 360) / 30
    lightness /= 100
    const range = (saturation / 100) * Math.min(lightness, 1 - lightness)
    const channel = (offset: number) => {
        const k = (offset + hue) % 12
        return Math.round(
            (lightness - range * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255
        )
    }

    return { red: channel(0), green: channel(8), blue: channel(4), alpha }
}
