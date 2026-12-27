import { alpha as alphaType } from "../numbers"
import { percent } from "../numbers/units"
import { HSLA } from "../types"
import { sanitize } from "../utils/sanitize"
import { isColorString, parseChannels } from "./utils"

export const parseHsla = (v: string): HSLA => {
    const [hue, saturation, lightness, alpha = 1] = parseChannels(v, 100)
    return { hue, saturation, lightness, alpha }
}

export const hslaTransform = ({
    hue,
    saturation,
    lightness,
    alpha = 1,
}: HSLA) =>
    "hsla(" +
    Math.round(hue) +
    ", " +
    percent.transform(sanitize(saturation)) +
    ", " +
    percent.transform(sanitize(lightness)) +
    ", " +
    sanitize(alphaType.transform(alpha)) +
    ")"

export const hsla = {
    test: /*@__PURE__*/ isColorString("hsl", "hue"),
    parse: (v: string | HSLA) => (typeof v === "string" ? parseHsla(v) : v),
    transform: hslaTransform,
}
