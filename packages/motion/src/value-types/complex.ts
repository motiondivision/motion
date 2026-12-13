import { parseColor, rgbaToString } from "./color"
import type { RGBA, ValueType } from "./types"
import { sanitize } from "./utils"

/**
 * One token per match, in order of preference:
 * - a CSS variable, with one level of nested brackets in its fallback
 * - a hex colour
 * - an rgb(a)/hsl(a) colour
 * - a function name such as "translate3d(", kept as text so the digits in
 *   it are not read as numbers
 * - a number
 */
// A literal (not `new RegExp` built from parts), so it tree-shakes
const tokenRegex =
    /(var\(--(?:[^()]|\([^()]*\))*\))|(#[\da-f]{3,8}|(?:rgb|hsl)a?\([^)]*\))|([a-z_][\w-]*\()|-?\d*\.?\d+(?:e[-+]?\d+)?/gi

export type ComplexValue = number | RGBA | string

export interface ComplexInfo {
    /**
     * Parsed values: numbers, colours (RGBA arrays) and CSS variables
     * (strings), so `typeof` tells them apart.
     */
    values: ComplexValue[]
    /** The text around the values; one more entry than `values` */
    split: string[]
}

/**
 * Split a string into its numbers, colours and CSS variables, and the text
 * around them.
 */
export const analyseComplexValue = (v: string | number): ComplexInfo => {
    const values: ComplexValue[] = []
    const split = (v + "")
        .replace(tokenRegex, (token, cssVar, colorToken, name) => {
            // A function name gives NaN here and stays text
            const value = colorToken
                ? parseColor(token)
                : cssVar || parseFloat(token)
            if (name || value === undefined) return token
            values.push(value)
            return "\0"
        })
        .split("\0")
    return { values, split }
}

/**
 * The order of colours and CSS variables in a complex value. Two values can
 * blend when these match and the origin has at least as many numbers.
 */
export const complexSignature = ({ values }: ComplexInfo) =>
    values
        .map((v) => typeof v)
        // "object" (colour) and "string" (variable) sort after "o"; "number" before
        .filter((type) => type > "o")
        .join()

const printValue = (v: ComplexValue) =>
    typeof v === "number"
        ? sanitize(v)
        : typeof v === "object"
        ? rgbaToString(v)
        : v

/**
 * A function that prints values into the template of `source`.
 */
export const createTransformer = (source: string | number) => {
    const { split } = analyseComplexValue(source)
    const length = split.length - 1
    return (values: ComplexValue[]): string => {
        let output = ""
        for (let i = 0; i < length; i++)
            output += split[i] + printValue(values[i])
        return output + split[length]
    }
}

const noneOf = (v: string | number, alpha = 0) => {
    const { values } = analyseComplexValue(v)
    return createTransformer(v)(
        values.map((value) =>
            typeof value === "number"
                ? 0
                : typeof value === "object"
                ? [value[0], value[1], value[2], alpha]
                : value
        )
    )
}

/**
 * Any string with numbers or colours in it, for example
 * "0px 0px 10px rgba(0, 0, 0, 0.2)" or "translateX(10px) rotate(5deg)".
 */
const tested = /* @__PURE__ */ new Map<string, boolean>()

export const complex: ValueType<ComplexValue[]> = {
    test: (v) => {
        if (typeof v !== "string" || !isNaN(v as any)) return false
        let is = tested.get(v)
        if (is === undefined) {
            is = analyseComplexValue(v).values.some(
                (value) => typeof value !== "string"
            )
            tested.size > 99 && tested.clear()
            tested.set(v, is)
        }
        return is
    },
    parse: (v) => analyseComplexValue(v).values,
    transform: undefined,
    /** Numbers become 0 and colours transparent */
    getAnimatableNone: (v) => noneOf(v),
}

/**
 * Masks use the alpha channel, so their none keeps colours opaque.
 */
export const getMaskNone = (v: string | number) => noneOf(v, 1)
