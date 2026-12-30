import { warning } from "motion-utils"
import { color } from "../../value/types/color"
import { hslaToRgba } from "../../value/types/color/hsla-to-rgba"
import { rgbaTransform } from "../../value/types/color/rgba"
import { Color, RGBA } from "../../value/types/types"
import { mixImmediate } from "./immediate"
import { mixNumber } from "./number"

// Linear color space blending
// Explained https://www.youtube.com/watch?v=LKnqECcg6Gw
// Demonstrated http://codepen.io/osublake/pen/xGVVaN
export const mixLinearColor = (from: number, to: number, v: number) => {
    const fromExpo = from * from
    const expo = v * (to * to - fromExpo) + fromExpo
    return expo < 0 ? 0 : Math.sqrt(expo)
}

function asRGBA(value: Color | string): RGBA | undefined {
    if (color.test(value)) {
        const parsed = color.parse(value)
        return "hue" in parsed ? hslaToRgba(parsed) : parsed
    }

    process.env.NODE_ENV !== "production" &&
        warning(
            false,
            `'${value}' is not an animatable color. Use the equivalent color code instead.`,
            "color-not-animatable"
        )
}

export const mixColor = (from: Color | string, to: Color | string) => {
    const fromRGBA = asRGBA(from)
    const toRGBA = asRGBA(to)

    if (!fromRGBA || !toRGBA) {
        return mixImmediate(from, to)
    }

    const blended = { ...fromRGBA }

    return (v: number) => {
        blended.red = mixLinearColor(fromRGBA.red, toRGBA.red, v)
        blended.green = mixLinearColor(fromRGBA.green, toRGBA.green, v)
        blended.blue = mixLinearColor(fromRGBA.blue, toRGBA.blue, v)
        blended.alpha = mixNumber(fromRGBA.alpha, toRGBA.alpha, v)
        return rgbaTransform(blended)
    }
}
