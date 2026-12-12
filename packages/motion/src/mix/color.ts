import { mixNumber } from "../utils/mix-number"
import { parseColor, rgbaToString } from "../value-types/color"
import type { RGBA } from "../value-types/types"

/**
 * Blend two parsed colours. Channels blend in linear RGB, which avoids the
 * dark, grey middle of a plain sRGB blend; alpha blends linearly.
 */
export const mixRGBA = (from: RGBA, to: RGBA) => {
    const blended = [...from]
    return (p: number): string => {
        for (let i = 0; i < 3; i++) {
            blended[i] = Math.sqrt(
                Math.max(0, from[i] * from[i] * (1 - p) + to[i] * to[i] * p)
            )
        }
        blended[3] = mixNumber(from[3], to[3], p)
        return rgbaToString(blended)
    }
}

/**
 * Blend two colour strings (hex, rgb(a), hsl(a)), output as rgba().
 */
export const mixColor = (from: string, to: string) =>
    mixRGBA(parseColor(from)!, parseColor(to)!)
