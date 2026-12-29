import { HSLA, RGBA } from "../types"
import { singleColorRegex } from "../utils/single-color-regex"
import { parseHex } from "./hex"
import { hslaTransform, parseHsla } from "./hsla"
import { parseRgba, rgbaTransform } from "./rgba"

export const color = {
    test: (v: any): boolean =>
        typeof v === "string"
            ? singleColorRegex.test(v)
            : v?.red !== undefined || v?.hue !== undefined,
    parse: (v: any): RGBA | HSLA =>
        typeof v !== "string"
            ? v
            : v[0] === "#"
            ? parseHex(v)
            : "rR".includes(v[0])
            ? parseRgba(v)
            : parseHsla(v),
    transform: (v: HSLA | RGBA | string) =>
        typeof v === "string"
            ? v
            : "red" in v
            ? rgbaTransform(v)
            : hslaTransform(v),
    getAnimatableNone: (v: string) => {
        const parsed = color.parse(v)
        parsed.alpha = 0
        return color.transform(parsed)
    },
}
