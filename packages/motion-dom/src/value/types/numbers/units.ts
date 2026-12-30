import { AnyResolvedKeyframe } from "../../../animation/types"

/*#__NO_SIDE_EFFECTS__*/
const createUnitType = (unit: string) => ({
    test: (v: AnyResolvedKeyframe) =>
        typeof v === "string" && v.endsWith(unit) && !v.includes(" "),
    parse: parseFloat,
    transform: (v: number | string) => `${v}${unit}`,
})

export const degrees = /*@__PURE__*/ createUnitType("deg")
export const percent = /*@__PURE__*/ createUnitType("%")
export const px = /*@__PURE__*/ createUnitType("px")
export const vh = /*@__PURE__*/ createUnitType("vh")
export const vw = /*@__PURE__*/ createUnitType("vw")

export const progressPercentage = /*@__PURE__*/ (() => ({
    ...percent,
    parse: (v: string) => percent.parse(v) / 100,
    transform: (v: number) => percent.transform(v * 100),
}))()
