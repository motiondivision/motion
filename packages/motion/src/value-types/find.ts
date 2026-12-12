import { color } from "./color"
import { complex } from "./complex"
import { number } from "./numbers"
import type { ValueType } from "./types"
import { degrees, percent, px, vh, vw } from "./units"

export const auto: ValueType<string> = {
    test: (v) => v === "auto",
    parse: (v) => v,
}

export const dimensionValueTypes: ValueType[] = [
    number,
    px,
    percent,
    degrees,
    vw,
    vh,
    auto,
]

const find = (types: ValueType[], v: any) => types.find((type) => type.test(v))

/**
 * The value type of a number or a single-unit string ("10px", "50%").
 */
export const findDimensionValueType = (v: any): ValueType | undefined =>
    find(dimensionValueTypes, v)

/**
 * The value type of any animatable value.
 */
export const findValueType = (v: any): ValueType | undefined =>
    find([...dimensionValueTypes, color, complex], v)

/**
 * Print a number with a value type (`10` -> "10px"); other values pass
 * through.
 */
export const getValueAsType = (value: any, type?: ValueType) =>
    type && type.transform && typeof value === "number"
        ? type.transform(value)
        : value

/** "10", "-0.5", ".5" */
export const isNumericalString = (v: string) =>
    /^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(v)

/** "0px", "0%", "0deg" but not "0" or "0.5px" */
export const isZeroValueString = (v: string) => /^0[^.\s]+$/.test(v)
