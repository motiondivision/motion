import type { ValueType } from "./types"

const createUnitType = (unit: string): ValueType<number> => ({
    test: (v) =>
        typeof v === "string" && v.endsWith(unit) && v.split(" ").length === 1,
    parse: parseFloat,
    transform: (v) => v + unit,
})

export const degrees = /* @__PURE__ */ createUnitType("deg")
export const percent = /* @__PURE__ */ createUnitType("%")
export const px = /* @__PURE__ */ createUnitType("px")
export const vh = /* @__PURE__ */ createUnitType("vh")
export const vw = /* @__PURE__ */ createUnitType("vw")

/**
 * A percentage held as a 0-1 progress value ("50%" <-> 0.5).
 */
export const progressPercentage: ValueType<number> =
    /* @__PURE__ */ Object.assign({}, percent, {
        parse: (v: string) => parseFloat(v) / 100,
        transform: (v: number) => v * 100 + "%",
    })
