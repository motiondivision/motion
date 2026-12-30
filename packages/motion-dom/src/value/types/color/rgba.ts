import { clamp } from "motion-utils"
import { alpha as alphaType } from "../numbers"
import { RGBA } from "../types"
import { sanitize } from "../utils/sanitize"
import { isColorString, parseChannels } from "./utils"

export const rgbUnit = {
    test: (v: any) => typeof v === "number",
    parse: parseFloat,
    transform: (v: number) => Math.round(clamp(0, 255, v)),
}

export const rgbaTransform = ({ red, green, blue, alpha = 1 }: RGBA) =>
    "rgba(" +
    rgbUnit.transform(red) +
    ", " +
    rgbUnit.transform(green) +
    ", " +
    rgbUnit.transform(blue) +
    ", " +
    sanitize(alphaType.transform(alpha)) +
    ")"

export const parseRgba = (v: string): RGBA => {
    const [red, green, blue, alpha = 1] = parseChannels(v, 255)
    return { red, green, blue, alpha }
}

export const rgba = {
    test: /*@__PURE__*/ isColorString("rgb", "red"),
    parse: (v: string | RGBA) => (typeof v === "string" ? parseRgba(v) : v),
    transform: rgbaTransform,
}
